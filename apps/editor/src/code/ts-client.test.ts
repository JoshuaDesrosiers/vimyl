import { describe, expect, it } from "vitest";
import { serve, type RpcPort } from "./rpc";
import { TsClient } from "./ts-client";
import { ScriptService } from "./ts/ts-service";
import { FILES } from "./ts/test-support";

/** A worker that runs the real service in this process. */
function inlineTsWorker(log: string[]): RpcPort {
  const service = new ScriptService(FILES);
  let inbox: (e: { data: unknown }) => void = () => undefined;
  const listeners: ((e: { data: unknown }) => void)[] = [];
  serve(
    { addEventListener: (_t, cb) => void (inbox = cb), postMessage: (m) => listeners.forEach((l) => l({ data: m })) },
    (m) => {
      log.push(String(m.op));
      switch (m.op) {
        case "set":
          for (const [p, t] of m.files as [string, string][]) service.setFile(p, t);
          for (const p of m.remove as string[]) service.removeFile(p);
          return true;
        case "diagnostics":
          return service.diagnostics(m.path as string);
        case "completions":
          return service.completions(m.path as string, m.pos as number);
        case "definition":
          return service.definition(m.path as string, m.pos as number);
        default:
          return null;
      }
    },
  );
  return {
    postMessage: (m) => void queueMicrotask(() => inbox({ data: m })),
    addEventListener: ((t: string, cb: never) => void (t === "message" && listeners.push(cb))) as RpcPort["addEventListener"],
    terminate: () => undefined,
  };
}

describe("TsClient", () => {
  it("sends only what changed, answers diagnostics, completions and definitions", async () => {
    const log: string[] = [];
    const client = new TsClient(() => inlineTsWorker(log));
    const a = 'export const x: number = "no";\n';
    await client.sync(new Map([["scripts/A.ts", a]]));
    expect((await client.diagnostics("scripts/A.ts"))[0]).toMatchObject({ severity: "error" });
    await client.sync(new Map([["scripts/A.ts", a]]));
    expect(log.filter((o) => o === "set")).toHaveLength(1);
    const b = 'export class B { value = 1; }\n';
    const c = 'import { B } from "./B";\nconst b = new B();\nb.v\n';
    await client.sync(new Map([["scripts/A.ts", a], ["scripts/B.ts", b], ["scripts/C.ts", c]]));
    expect((await client.completions("scripts/C.ts", c.length - 1)).map((x) => x.label)).toContain("value");
    expect(await client.definition("scripts/C.ts", c.indexOf("new B") + 5)).toMatchObject({ path: "scripts/B.ts", editable: true });
    await client.sync(new Map([["scripts/B.ts", b]]));
    expect(await client.diagnostics("scripts/A.ts")).toEqual([]);
    client.dispose();
  });

  it("a worker that goes away is replaced and given every script again", async () => {
    const log: string[] = [];
    let n = 0;
    const client = new TsClient(() => {
      n++;
      return inlineTsWorker(log);
    });
    const scripts = new Map([["scripts/A.ts", "export const a: number = 1;\n"]]);
    await client.sync(scripts);
    client.dispose();
    await client.sync(scripts);
    expect(n).toBe(2);
    expect(await client.diagnostics("scripts/A.ts")).toEqual([]);
    expect(log.filter((o) => o === "set")).toHaveLength(2);
  });
});
