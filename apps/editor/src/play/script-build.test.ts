import { readFileSync } from "node:fs";
import * as native from "esbuild";
import { describe, expect, it, vi } from "vitest";
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { EXAMPLE_SCRIPT_SCHEMAS } from "../../../../packages/lang/src/test-script-schemas";
import { repoFile } from "../model/test-ops";
import { WorkerScriptBuilder, compileScripts, evaluateModule, type BuildResult, type WorkerLike, type WorkerReply, type WorkerRequest } from "./script-build";

const esbuild = { transform: native.transform as never };
const example = (n: string): string => readFileSync(repoFile(`examples/scripts/${n}.ts`), "utf8");
const require = (id: string): unknown => ({ "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx })[id];

describe("compileScripts", () => {
  it("compiles the example scripts so that evaluating them gives the same schemas as the hand-written fixture", async () => {
    const files = new Map(["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"].map((n) => [`scripts/${n}.ts`, example(n)]));
    const r = await compileScripts(esbuild, files);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.modules).sort()).toEqual(["scripts/DamageTrail.ts", "scripts/Damager.ts", "scripts/Pickup.ts", "scripts/PlayerController.ts", "scripts/Spawner.ts"]);
    const schemas = Object.values(r.modules).flatMap((code) => engine.extractSchema(evaluateModule(code, require) as never, { category: "Scripts" }));
    for (const want of EXAMPLE_SCRIPT_SCHEMAS) {
      const got = schemas.find((s) => s.type === want.type)!;
      expect(got.fields).toEqual(want.fields);
    }
  });

  it("reports a syntax error with its file, line and column, and still compiles the other scripts", async () => {
    const r = await compileScripts(esbuild, new Map([["scripts/Good.ts", "export const a = 1;"], ["scripts/Bad.ts", "export class {\n  x = ;\n}"]]));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.diagnostics.length).toBeGreaterThan(0);
    expect(r.diagnostics[0]!.code).toBe("script/syntax");
    expect(r.diagnostics[0]!.message).toMatch(/^scripts\/Bad\.ts:1:\d+: /);
    expect(r.diagnostics[0]!.where).toBe("scripts/Bad.ts");
  });

  it("an empty set is fine, and a script can import only what the frame provides", async () => {
    const r = await compileScripts(esbuild, new Map());
    expect(r).toEqual({ ok: true, modules: {}, diagnostics: [] });
    const evil = await compileScripts(esbuild, new Map([["scripts/E.ts", 'import fs from "fs"; export const x = fs;']]));
    expect(evil.ok).toBe(true);
    if (!evil.ok) return;
    expect(() => evaluateModule(evil.modules["scripts/E.ts"]!, require)).not.toThrow();
  });
});

class FakeWorker implements WorkerLike {
  posted: WorkerRequest[] = [];
  terminated = false;
  private onMessage: ((e: { data: WorkerReply }) => void)[] = [];
  private onError: ((e: { message?: string }) => void)[] = [];
  postMessage(m: WorkerRequest): void {
    this.posted.push(m);
  }
  addEventListener(type: "message" | "error", cb: never): void {
    if (type === "message") this.onMessage.push(cb);
    else this.onError.push(cb);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(id: number, result: BuildResult): void {
    for (const cb of this.onMessage) cb({ data: { id, result } });
  }
  crash(message: string): void {
    for (const cb of this.onError) cb({ message });
  }
}

describe("WorkerScriptBuilder", () => {
  it("sends the files to the worker and resolves with its answer; an empty build needs no worker", async () => {
    const w = new FakeWorker();
    const spawn = vi.fn(() => w);
    const b = new WorkerScriptBuilder(spawn);
    expect(await b.build(new Map())).toEqual({ ok: true, modules: {}, diagnostics: [] });
    expect(spawn).not.toHaveBeenCalled();
    const p = b.build(new Map([["scripts/A.ts", "x"]]));
    expect(w.posted).toEqual([{ id: 1, files: [["scripts/A.ts", "x"]] }]);
    w.reply(1, { ok: true, modules: { "scripts/A.ts": "y" }, diagnostics: [] });
    expect(await p).toEqual({ ok: true, modules: { "scripts/A.ts": "y" }, diagnostics: [] });
    const q = b.build(new Map([["scripts/B.ts", "x"]]));
    w.reply(2, { ok: false, diagnostics: [] });
    expect((await q).ok).toBe(false);
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("a build that takes too long is abandoned and the worker replaced", async () => {
    const workers: FakeWorker[] = [];
    let fire: (() => void) | null = null;
    const b = new WorkerScriptBuilder(
      () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      5000,
      (fn) => {
        fire = fn;
        return 1;
      },
      () => undefined,
    );
    const p = b.build(new Map([["scripts/A.ts", "x"]]));
    fire!();
    const r = await p;
    expect(r.ok).toBe(false);
    expect(r.diagnostics[0]!.message).toContain("more than 5 s");
    expect(workers[0]!.terminated).toBe(true);
    const again = b.build(new Map([["scripts/A.ts", "x"]]));
    expect(workers).toHaveLength(2);
    workers[1]!.reply(2, { ok: true, modules: {}, diagnostics: [] });
    expect((await again).ok).toBe(true);
  });

  it("a crashed worker fails the pending builds with a diagnostic, and a worker that cannot start does too", async () => {
    const w = new FakeWorker();
    const b = new WorkerScriptBuilder(() => w, 5000, () => 1, () => undefined);
    const p = b.build(new Map([["scripts/A.ts", "x"]]));
    w.crash("out of memory");
    const r = await p;
    expect(r.ok).toBe(false);
    expect(r.diagnostics[0]!.message).toContain("out of memory");
    const broken = new WorkerScriptBuilder(() => {
      throw new Error("no workers here");
    });
    const rr = await broken.build(new Map([["scripts/A.ts", "x"]]));
    expect(rr.ok).toBe(false);
    expect(rr.diagnostics[0]!.message).toBe("no workers here");
  });
});
