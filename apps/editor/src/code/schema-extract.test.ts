import { readFileSync } from "node:fs";
import { transform } from "esbuild";
import { describe, expect, it } from "vitest";
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { EXAMPLE_SCRIPT_SCHEMAS } from "../../../../packages/lang/src/test-script-schemas";
import { repoFile } from "../model/test-ops";
import { compileScripts } from "../play/script-build";
import type { ScriptModules } from "../play/protocol";
import { RpcClient, serve, type RpcPort, type RpcTimers } from "./rpc";
import { extractOne, MODULE_TIMEOUT_MS, SchemaClient, type ExtractRequest } from "./schema-extract";

const shared = { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx };
const NAMES = ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"];

async function compiled(extra: Record<string, string> = {}): Promise<ScriptModules> {
  const scripts = new Map<string, string>(NAMES.map((n) => [`scripts/${n}.ts`, readFileSync(repoFile(`examples/scripts/${n}.ts`), "utf8")]));
  for (const [k, v] of Object.entries(extra)) scripts.set(k, v);
  const r = await compileScripts({ transform: (input, options) => transform(input, options) as never }, scripts);
  if (!r.ok) throw new Error(r.diagnostics.map((d) => d.message).join("\n"));
  return r.modules;
}

describe("extractOne: the schemas the compiled scripts really declare", () => {
  it("reads the fields of every example script (name, type, default, range) as the hand-written fixture says", async () => {
    const modules = await compiled();
    for (const n of NAMES.filter((x) => x !== "DamageTrail")) {
      const r = extractOne(modules, shared, `scripts/${n}.ts`);
      expect(r.diagnostics, n).toEqual([]);
      expect(r.schemas).toHaveLength(1);
      const want = EXAMPLE_SCRIPT_SCHEMAS.find((s) => s.type === n)!;
      expect(r.schemas[0]!.type).toBe(n);
      expect(r.schemas[0]!.source).toEqual({ script: `./scripts/${n}.ts` });
      expect(r.schemas[0]!.fields.map((f) => [f.key, f.type, f.default, f.min, f.max])).toEqual(want.fields.map((f) => [f.key, f.type, f.default, f.min, f.max]));
    }
  });

  it("DamageTrail: hold, rate and the view model reference, in the file's order", async () => {
    const r = extractOne(await compiled(), shared, "scripts/DamageTrail.ts");
    expect(r.schemas[0]!.fields.map((f) => `${f.key}:${f.type}`)).toEqual(["hold:number", "rate:number", "player:data"]);
    expect(r.schemas[0]!.fields[0]).toMatchObject({ min: 0, default: { t: "num", v: 350 } });
  });

  it("a new field written in the script appears, and a script of several classes gives one schema each", async () => {
    const src = `import { Component, field } from "@griddle/engine";
export class A extends Component { @field({ min: 1, max: 9 }) lives = 3; @field() title = "x"; }
export class B extends Component { @field({ type: "bool" }) on = true; }
export const notAComponent = 5;
`;
    const r = extractOne(await compiled({ "scripts/Pair.ts": src }), shared, "scripts/Pair.ts");
    expect(r.schemas.map((s) => s.type)).toEqual(["A", "B"]);
    expect(r.schemas[0]!.fields.map((f) => [f.key, f.type, f.min, f.max])).toEqual([["lives", "number", 1, 9], ["title", "text", undefined, undefined]]);
  });

  it("scripts can extend the physics and fx components, and import each other", async () => {
    const modules = await compiled({
      "scripts/Bouncy.ts": `import { RigidBody } from "@griddle/physics";
import { HitFlash } from "@griddle/fx";
import { Pickup } from "./Pickup";
export class Bouncy extends RigidBody { @field({ min: 0 }) bounce = 2; }
void HitFlash; void Pickup;
import { field } from "@griddle/engine";
`,
    });
    const r = extractOne(modules, shared, "scripts/Bouncy.ts");
    expect(r.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(r.schemas.map((s) => s.type)).toContain("Bouncy");
  });

  it("reports a script that throws when it loads, an import it cannot satisfy and a path that was not compiled", async () => {
    const modules = await compiled({
      "scripts/Boom.ts": 'throw new Error("nope");\nexport {};\n',
      "scripts/Net.ts": 'import fs from "node:fs";\nexport const x = fs;\n',
      "scripts/Gone.ts": 'import { a } from "./Missing";\nexport const x = a;\n',
    });
    expect(extractOne(modules, shared, "scripts/Boom.ts").diagnostics[0]).toMatchObject({ severity: "error", code: "script/failed" });
    expect(extractOne(modules, shared, "scripts/Boom.ts").diagnostics[0]!.message).toContain("nope");
    expect(extractOne(modules, shared, "scripts/Net.ts").diagnostics[0]!.message).toContain("node:fs");
    expect(extractOne(modules, shared, "scripts/Gone.ts").diagnostics[0]!.message).toContain("./Missing");
    expect(extractOne(modules, shared, "scripts/Nope.ts").diagnostics[0]).toMatchObject({ code: "script/missing" });
  });

  it("an import cycle is a diagnostic, not a hang", async () => {
    const modules = await compiled({ "scripts/P.ts": 'import "./Q";\nexport const p = 1;\n', "scripts/Q.ts": 'import "./P";\nexport const q = 1;\n' });
    expect(extractOne(modules, shared, "scripts/P.ts").diagnostics[0]!.message).toContain("cycle");
  });
});

/** A worker that answers like the real one, in this process. */
function inlineWorker(): RpcPort & { terminated: boolean } {
  const listeners: ((e: { data: unknown }) => void)[] = [];
  const scope = {
    addEventListener: (_t: "message", cb: (e: { data: unknown }) => void) => void (inbox = cb),
    postMessage: (m: unknown) => listeners.forEach((l) => l({ data: m })),
  };
  let inbox: (e: { data: unknown }) => void = () => undefined;
  serve(scope, (m) => (m.op === "ping" ? true : extractOne((m as unknown as ExtractRequest).modules, shared, (m as unknown as ExtractRequest).path)));
  return {
    terminated: false,
    postMessage(m: unknown) {
      queueMicrotask(() => inbox({ data: m }));
    },
    addEventListener(t: string, cb: (e: never) => void) {
      if (t === "message") listeners.push(cb as (e: { data: unknown }) => void);
    },
    terminate() {
      this.terminated = true;
    },
  } as RpcPort & { terminated: boolean };
}

/** Timers a test steps by hand. */
function fakeTimers(): RpcTimers & { fire(): void; active(): number } {
  const timers = new Map<number, () => void>();
  let n = 0;
  return {
    set(fn) {
      timers.set(++n, fn);
      return n;
    },
    clear(h) {
      timers.delete(h as number);
    },
    fire() {
      const [first] = [...timers.values()];
      first?.();
    },
    active: () => timers.size,
  };
}

describe("SchemaClient and the 500 ms deadline", () => {
  it("reads the schemas through a worker, and starts a clean worker for every extraction", async () => {
    const spawned: (RpcPort & { terminated: boolean })[] = [];
    const client = new SchemaClient(() => {
      const w = inlineWorker();
      spawned.push(w);
      return w;
    });
    const modules = await compiled();
    const a = await client.extract(modules, ["scripts/Pickup.ts", "scripts/Damager.ts"]);
    expect(a.map((r) => r.schemas[0]!.type)).toEqual(["Pickup", "Damager"]);
    const first = spawned[0]!;
    expect(first.terminated).toBe(true);
    await client.extract(modules, ["scripts/Pickup.ts"]);
    expect(spawned.length).toBeGreaterThanOrEqual(2);
    expect(spawned[1]).not.toBe(first);
    client.dispose();
  });

  it("a module that never answers is reported after the deadline and one longer retry, its worker is terminated, and the others are still read", async () => {
    const timers = fakeTimers();
    const ports: (RpcPort & { terminated: boolean; hang: boolean })[] = [];
    const modules = await compiled();
    const client = new SchemaClient(
      () => {
        const real = inlineWorker();
        const port = Object.assign(real, { hang: false });
        const post = real.postMessage.bind(real);
        real.postMessage = (m: unknown): void => {
          if ((m as { path?: string }).path === "scripts/Spawner.ts") {
            port.hang = true; // an endless loop: no reply ever comes
            return;
          }
          post(m);
        };
        ports.push(port);
        return port;
      },
      timers,
      MODULE_TIMEOUT_MS,
    );
    const pending = client.extract(modules, ["scripts/Pickup.ts", "scripts/Spawner.ts", "scripts/Damager.ts"]);
    // Let the first module answer, then the hung one start waiting, then the clock runs out.
    for (let i = 0; i < 20 && !ports.some((p) => p.hang); i++) await new Promise((r) => setTimeout(r, 0));
    expect(ports.some((p) => p.hang)).toBe(true);
    timers.fire();
    // A timeout is tried once more on a fresh worker with a longer deadline (a cold first load is not an endless loop).
    for (let i = 0; i < 20 && ports.filter((p) => p.hang).length < 2; i++) await new Promise((r) => setTimeout(r, 0));
    expect(ports.filter((p) => p.hang)).toHaveLength(2);
    timers.fire();
    const results = await pending;
    expect(results.map((r) => r.path)).toEqual(["scripts/Pickup.ts", "scripts/Spawner.ts", "scripts/Damager.ts"]);
    expect(results[0]!.schemas[0]!.type).toBe("Pickup");
    expect(results[1]!.schemas).toEqual([]);
    expect(results[1]!.diagnostics[0]).toMatchObject({ severity: "error", code: "script/timeout" });
    expect(results[1]!.diagnostics[0]!.message).toContain("2000 ms");
    expect(results[2]!.schemas[0]!.type).toBe("Damager");
    expect(ports.filter((p) => p.hang).every((p) => p.terminated)).toBe(true);
    client.dispose();
  });
});

describe("RpcClient", () => {
  it("answers requests by id, and a worker error answers everything waiting", async () => {
    let onError: (e: { message?: string }) => void = () => undefined;
    let post: (m: unknown) => void = () => undefined;
    let onMessage: (e: { data: unknown }) => void = () => undefined;
    const port: RpcPort = {
      postMessage: (m) => post(m),
      addEventListener: ((t: string, cb: never) => (t === "message" ? (onMessage = cb) : (onError = cb))) as RpcPort["addEventListener"],
      terminate: () => undefined,
    };
    const rpc = new RpcClient(() => port);
    post = (m) => onMessage({ data: { id: (m as { id: number }).id, value: "pong" } });
    expect(await rpc.request({ op: "x" })).toEqual({ ok: true, value: "pong" });
    post = (m) => onMessage({ data: { id: (m as { id: number }).id, error: "bad" } });
    expect(await rpc.request({ op: "x" })).toEqual({ ok: false, reason: "failed", message: "bad" });
    post = () => undefined;
    const waiting = rpc.request({ op: "x" });
    onError({ message: "boom" });
    expect(await waiting).toMatchObject({ ok: false, reason: "crashed" });
    expect(rpc.started).toBe(1);
    post = (m) => onMessage({ data: { id: (m as { id: number }).id, value: 1 } });
    expect((await rpc.request({ op: "x" })).ok).toBe(true);
    expect(rpc.started).toBe(2);
    // Unrelated and malformed messages are ignored.
    onMessage({ data: null });
    onMessage({ data: { id: 999, value: 1 } });
    onMessage({ data: "hi" });
  });
});
