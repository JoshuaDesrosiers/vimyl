import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { repoFile } from "../../model/test-ops";
import { ScriptService } from "./ts-service";
import { FILES } from "./test-support";
import { TYPINGS } from "./typings.generated";

const example = (name: string): string => readFileSync(repoFile(`examples/scripts/${name}.ts`), "utf8");

describe("ScriptService", () => {
  it("type-checks every example script clean, with the engine, physics and fx types and the imports between scripts", () => {
    const svc = new ScriptService(FILES);
    const names = ["PlayerController", "Spawner", "Pickup", "Damager", "DamageTrail"];
    for (const n of names) svc.setFile(`scripts/${n}.ts`, example(n));
    for (const n of names) expect(svc.diagnostics(`scripts/${n}.ts`).map((d) => `${n}: ${d.message}`), n).toEqual([]);
  });

  it("reports a type error with its position, and clears it when the text is fixed", () => {
    const svc = new ScriptService(FILES);
    const bad = `${example("Pickup")}\nexport const wrong: number = "ten";\n`;
    svc.setFile("scripts/PlayerController.ts", example("PlayerController"));
    svc.setFile("scripts/Pickup.ts", bad);
    const d = svc.diagnostics("scripts/Pickup.ts");
    expect(d.length).toBeGreaterThan(0);
    expect(d[0]!.severity).toBe("error");
    expect(bad.slice(d[0]!.from, d[0]!.to)).toBe("wrong");
    svc.setFile("scripts/Pickup.ts", example("Pickup"));
    expect(svc.diagnostics("scripts/Pickup.ts")).toEqual([]);
  });

  it("reports syntax errors and unknown imports", () => {
    const svc = new ScriptService(FILES);
    svc.setFile("scripts/A.ts", 'import { Nope } from "@griddle/engine";\nexport class A { \n');
    const messages = svc.diagnostics("scripts/A.ts").map((d) => d.message).join("\n");
    expect(messages).toMatch(/Nope/);
    expect(messages).toMatch(/expected|Declaration|\}/i);
  });

  it("completes members of the engine's classes", () => {
    const svc = new ScriptService(FILES);
    const src = 'import { Component } from "@griddle/engine";\nexport class A extends Component {\n  update(dt: number) {\n    this.no\n  }\n}\n';
    svc.setFile("scripts/A.ts", src);
    const labels = svc.completions("scripts/A.ts", src.indexOf("this.no") + 7).map((c) => c.label);
    expect(labels).toContain("node");
    const hook = svc.completions("scripts/A.ts", src.indexOf("this.no") + 5).map((c) => c.label);
    expect(hook).toEqual(expect.arrayContaining(["node", "scene", "time"]));
  });

  it("completes the physics and fx exports in an import", () => {
    const svc = new ScriptService(FILES);
    const src = 'import { Rig } from "@griddle/physics";\nimport { Hit } from "@griddle/fx";\n';
    svc.setFile("scripts/A.ts", src);
    expect(svc.completions("scripts/A.ts", src.indexOf("Rig") + 3).map((c) => c.label)).toContain("RigidBody");
    expect(svc.completions("scripts/A.ts", src.indexOf("Hit") + 3).map((c) => c.label)).toContain("HitFlash");
  });

  it("goes to the definition of an imported script class (an editable file) and of an engine class (typings, read-only)", () => {
    const svc = new ScriptService(FILES);
    for (const n of ["PlayerController", "Damager"]) svc.setFile(`scripts/${n}.ts`, example(n));
    const damager = example("Damager");
    const local = svc.definition("scripts/Damager.ts", damager.indexOf("PlayerController)") + 3);
    expect(local).toMatchObject({ path: "scripts/PlayerController.ts", editable: true });
    expect(example("PlayerController").slice(local!.from, local!.to)).toBe("PlayerController");
    const engine = svc.definition("scripts/Damager.ts", damager.indexOf("Component {") + 3);
    expect(engine).toMatchObject({ editable: false });
    expect(engine!.path).toMatch(/^\/typings\/core\//);
    expect(svc.definition("scripts/Damager.ts", 0)).toBeNull();
  });

  it("knows a script only while it is set", () => {
    const svc = new ScriptService(FILES);
    svc.setFile("scripts/A.ts", "export const a = 1;\n");
    expect(svc.paths()).toEqual(["scripts/A.ts"]);
    svc.removeFile("scripts/A.ts");
    expect(svc.paths()).toEqual([]);
    expect(svc.diagnostics("scripts/A.ts")).toEqual([]);
    expect(svc.completions("scripts/A.ts", 0)).toEqual([]);
  });
});

describe("typings.generated", () => {
  it("declares every runtime export of the packages a script imports from", async () => {
    const core = await import("@griddle/core");
    const physics = await import("@griddle/physics");
    const fx = await import("@griddle/fx");
    for (const [pkg, mod] of [["core", core], ["physics", physics], ["fx", fx]] as const) {
      const index = TYPINGS[`/typings/${pkg}/index.d.ts`];
      expect(index, pkg).toBeDefined();
      const missing = Object.keys(mod).filter((name) => !new RegExp(`\\b${name}\\b`).test(index!));
      expect(missing, `${pkg} exports not in its typings`).toEqual([]);
    }
  });

  it("holds declaration files only, no test helpers", () => {
    for (const [path, text] of Object.entries(TYPINGS)) {
      expect(path.endsWith(".d.ts"), path).toBe(true);
      expect(path).not.toMatch(/test|bench|alloc-harness/);
      expect(text).not.toContain("sourceMappingURL");
    }
  });
});
