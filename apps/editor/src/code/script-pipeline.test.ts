import { readFileSync } from "node:fs";
import { transform } from "esbuild";
import { describe, expect, it, vi } from "vitest";
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { Project } from "../model/project";
import { repoFile } from "../model/test-ops";
import { compileScripts, type BuildResult, type ScriptBuilder } from "../play/script-build";
import { extractOne, type Extracted } from "./schema-extract";
import { BUILD_DELAY_MS, ScriptPipeline, detectRename, importsOf, locateMessage, type PipelineTimers, type SchemaSource } from "./script-pipeline";

const shared = { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx };
const example = (n: string): string => readFileSync(repoFile(`examples/scripts/${n}.ts`), "utf8");

/** A builder that compiles with the real esbuild, in this process, and counts what it was asked. */
class FakeBuilder implements ScriptBuilder {
  requests: string[][] = [];
  hold: Promise<void> | null = null;
  async build(scripts: ReadonlyMap<string, string>): Promise<BuildResult> {
    this.requests.push([...scripts.keys()]);
    if (this.hold !== null) await this.hold;
    return compileScripts({ transform: (input, options) => transform(input, options) as never }, scripts);
  }
}

class FakeSchemas implements SchemaSource {
  calls: string[][] = [];
  async extract(modules: Record<string, string>, paths: readonly string[]): Promise<Extracted[]> {
    this.calls.push([...paths]);
    return paths.map((p) => extractOne(modules, shared, p));
  }
}

function fakeTimers(): PipelineTimers & { run(): void; waiting(): number } {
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
    run() {
      const all = [...timers.values()];
      timers.clear();
      for (const f of all) f();
    },
    waiting: () => timers.size,
  };
}

function setup(names = ["PlayerController", "Pickup"]) {
  const files = new Map<string, string>([["hud.grd", "griddle 1\n"]]);
  for (const n of names) files.set(`scripts/${n}.ts`, example(n));
  const project = Project.fromFiles("t", files);
  const builder = new FakeBuilder();
  const schemas = new FakeSchemas();
  const timers = fakeTimers();
  const pipeline = new ScriptPipeline(project, builder, schemas, timers, BUILD_DELAY_MS, () => 0);
  return { project, builder, schemas, timers, pipeline };
}

describe("ScriptPipeline", () => {
  it("builds every script at start and publishes the schemas the code declares to the project", async () => {
    const s = setup();
    expect(await s.pipeline.start()).toBe(true);
    const got = s.project.extractedSchemas.value;
    expect([...got.keys()].sort()).toEqual(["scripts/Pickup.ts", "scripts/PlayerController.ts"]);
    expect(got.get("scripts/PlayerController.ts")![0]!.fields.map((f) => f.key)).toEqual(["speed", "jumpVelocity", "coyoteMs", "player"]);
    // The registry the inspector uses now has the extracted ones.
    expect(s.project.registry.value.get("PlayerController")!.fields.map((f) => f.key)).toContain("coyoteMs");
    expect(s.pipeline.problems.value).toEqual([]);
    s.pipeline.dispose();
  });

  it("a new @field written in the script reaches the inspector's registry after the pause, and only that script is rebuilt", async () => {
    const s = setup();
    await s.pipeline.start();
    s.builder.requests.length = 0;
    const text = example("Pickup").replace("export class Pickup extends Component {", 'export class Pickup extends Component {\n  @field({ min: 0, max: 5 }) bonus = 2;');
    s.project.setScript("scripts/Pickup.ts", text);
    expect(s.timers.waiting()).toBe(1);
    expect(s.pipeline.busy.value).toBe(true);
    expect(s.project.registry.value.get("Pickup")!.fields.map((f) => f.key)).not.toContain("bonus");
    s.timers.run();
    await vi.waitFor(() => expect(s.pipeline.busy.value).toBe(false));
    expect(s.builder.requests).toEqual([["scripts/Pickup.ts"]]);
    const fields = s.project.registry.value.get("Pickup")!.fields;
    expect(fields.map((f) => f.key)).toContain("bonus");
    expect(fields.find((f) => f.key === "bonus")).toMatchObject({ min: 0, max: 5, default: { t: "num", v: 2 } });
  });

  it("typing again restarts the wait: one build for a burst of edits", async () => {
    const s = setup();
    await s.pipeline.start();
    s.builder.requests.length = 0;
    for (let i = 0; i < 5; i++) s.project.setScript("scripts/Pickup.ts", `${example("Pickup")}\nexport const burst = ${i};`);
    expect(s.timers.waiting()).toBe(1);
    s.timers.run();
    await vi.waitFor(() => expect(s.pipeline.busy.value).toBe(false));
    expect(s.builder.requests).toHaveLength(1);
  });

  it("save (flush) builds at once without the wait", async () => {
    const s = setup();
    await s.pipeline.start();
    s.project.setScript("scripts/Pickup.ts", `${example("Pickup")}\nexport const z = 1;`);
    expect(await s.pipeline.flush()).toBe(true);
    expect(s.timers.waiting()).toBe(0);
    expect(s.pipeline.modules["scripts/Pickup.ts"]).toContain("z");
  });

  it("a syntax error keeps the last good schemas and shows the error with its position; fixing it clears the error", async () => {
    const s = setup();
    await s.pipeline.start();
    s.project.setScript("scripts/Pickup.ts", `${example("Pickup")}\nexport class {`);
    expect(await s.pipeline.flush()).toBe(false);
    expect(s.project.extractedSchemas.value.get("scripts/Pickup.ts")![0]!.type).toBe("Pickup");
    const problem = s.pipeline.problems.value.find((d) => d.severity === "error")!;
    expect(problem.where).toBe("scripts/Pickup.ts");
    expect(locateMessage(problem.message)).toMatchObject({ path: "scripts/Pickup.ts", line: expect.any(Number), col: expect.any(Number) });
    s.project.setScript("scripts/Pickup.ts", example("Pickup"));
    expect(await s.pipeline.flush()).toBe(true);
    expect(s.pipeline.problems.value).toEqual([]);
  });

  it("a script that throws when it loads is a problem, and its old schemas stay", async () => {
    const s = setup();
    await s.pipeline.start();
    s.project.setScript("scripts/Pickup.ts", `throw new Error("no way");\n${example("Pickup")}`);
    await s.pipeline.flush();
    expect(s.pipeline.problems.value.some((d) => d.code === "script/failed" && d.message.includes("no way"))).toBe(true);
    expect(s.project.extractedSchemas.value.get("scripts/Pickup.ts")![0]!.type).toBe("Pickup");
  });

  it("a script that is deleted loses its schemas", async () => {
    const s = setup();
    await s.pipeline.start();
    const next = new Map(s.project.scripts.value);
    next.delete("scripts/Pickup.ts");
    s.project.scripts.value = next;
    await s.pipeline.flush();
    expect([...s.project.extractedSchemas.value.keys()]).toEqual(["scripts/PlayerController.ts"]);
  });

  it("rebuilds the scripts that import a changed one (a base class changed)", async () => {
    const s = setup(["PlayerController", "Pickup"]);
    await s.pipeline.start();
    s.schemas.calls.length = 0;
    s.project.setScript("scripts/PlayerController.ts", `${example("PlayerController")}\nexport const changed = 1;`);
    await s.pipeline.flush();
    // Pickup imports PlayerController, so its schema is read again too.
    expect(s.schemas.calls.flat().sort()).toEqual(["scripts/Pickup.ts", "scripts/PlayerController.ts"]);
  });

  it("tells listeners what changed, once per build, with the compiled code", async () => {
    const s = setup();
    await s.pipeline.start();
    const seen: string[][] = [];
    s.pipeline.onBuilt((e) => void seen.push(e.changed));
    s.project.setScript("scripts/Pickup.ts", `${example("Pickup")}\n// edited`);
    await s.pipeline.flush();
    await s.pipeline.flush();
    expect(seen).toEqual([["scripts/Pickup.ts"]]);
  });

  it("an edit made while a build runs is built right after it, not lost and not doubled", async () => {
    const s = setup();
    await s.pipeline.start();
    s.builder.requests.length = 0;
    let release!: () => void;
    s.builder.hold = new Promise<void>((r) => (release = r));
    s.project.setScript("scripts/Pickup.ts", `${example("Pickup")}\nexport const marker = "one";`);
    const first = s.pipeline.flush();
    s.project.setScript("scripts/Pickup.ts", `${example("Pickup")}\nexport const marker = "two";`);
    const second = s.pipeline.flush();
    s.builder.hold = null;
    release();
    await Promise.all([first, second]);
    await vi.waitFor(() => expect(s.pipeline.busy.value).toBe(false));
    expect(s.pipeline.modules["scripts/Pickup.ts"]).toContain("two");
    expect(s.builder.requests.length).toBeLessThanOrEqual(3);
  });

  it("reports a probable rename: one class gone and one new in the same script", async () => {
    const s = setup(["PlayerController", "Pickup"]);
    await s.pipeline.start();
    const renames: unknown[] = [];
    s.pipeline.onRename((r) => void renames.push(r));
    s.project.setScript("scripts/Pickup.ts", example("Pickup").replace(/\bPickup\b/g, "Collectable"));
    await s.pipeline.flush();
    expect(renames).toEqual([{ path: "scripts/Pickup.ts", from: "Pickup", to: "Collectable" }]);
    // Adding a class is not a rename.
    s.project.setScript("scripts/Pickup.ts", `${example("Pickup").replace(/\bPickup\b/g, "Collectable")}\nexport class Extra extends Component {}`);
    await s.pipeline.flush();
    expect(renames).toHaveLength(1);
  });

  it("detectRename needs exactly one class gone and one new", () => {
    const sch = (...names: string[]) => names.map((type) => ({ type, category: "Scripts", fields: [], source: { script: "./x.ts" } }));
    expect(detectRename("x", sch("A"), sch("B"))).toEqual({ path: "x", from: "A", to: "B" });
    expect(detectRename("x", sch("A", "C"), sch("B", "C"))).toEqual({ path: "x", from: "A", to: "B" });
    expect(detectRename("x", sch("A"), sch("A"))).toBeNull();
    expect(detectRename("x", sch("A"), sch("B", "C"))).toBeNull();
    expect(detectRename("x", sch(), sch("B"))).toBeNull();
  });

  it("locateMessage and importsOf read what the compiler and the module say", () => {
    expect(locateMessage("scripts/A.ts:3:5: Unexpected \"}\"")).toEqual({ path: "scripts/A.ts", line: 3, col: 5, text: 'Unexpected "}"' });
    expect(locateMessage("the script compiler stopped")).toBeNull();
    expect(importsOf('const a = require("./Other"); require("../x/Y.ts"); require("@griddle/engine");', "scripts/A.ts")).toEqual(["scripts/Other.ts", "x/Y.ts"]);
  });
});
