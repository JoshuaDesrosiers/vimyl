import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EXAMPLE_SCRIPT_SCHEMAS } from "../../../../packages/lang/src/test-script-schemas";
import { scanScript, tokenize } from "./script-scan";

const example = (name: string): string => readFileSync(fileURLToPath(new URL(`../../../../examples/scripts/${name}.ts`, import.meta.url)), "utf8");

describe("scanScript", () => {
  for (const schema of EXAMPLE_SCRIPT_SCHEMAS) {
    it(`reads the same schema from examples/scripts/${schema.type}.ts as the hand-written fixture`, () => {
      const r = scanScript(example(schema.type), `./scripts/${schema.type}.ts`);
      expect(r.problems).toEqual([]);
      expect(r.schemas).toEqual([schema]);
    });
  }

  it("reads every field type, decorators on their own line, and comments", () => {
    const src = `
      import { Component, field } from "@griddle/engine";
      export class Everything extends Component {
        // a comment with @field(fake) inside
        @field({ min: 0, max: 10, step: 0.5, tooltip: "speed" })
        speed = 5;
        @field({ type: "int", min: -3 }) lives = 3;
        @field() alive = true;
        @field() title = "Hello 'world'";
        @field({ type: "enum", options: ["a", "b"] }) mode = "a";
        @field({ type: "color" }) tint = "w";
        @field() offset = { x: 1, y: -2 };
        @field({ type: "list", of: "number" }) path: number[] = [1, 2.5, -3];
        @field() names = ["a", "b"];
        @field({ type: "node" }) target!: SceneNode;
        @field({ type: "prefab" }) gem!: Prefab;
        @field({ type: "data" }) player!: DataRef<"Player">;
        @field({ type: "asset" }) sound: string = "";
        private notAField = 1;
        update() { const x = { a: 1 }; if (x) { return; } }
      }
    `;
    const { schemas, problems } = scanScript(src, "./scripts/Everything.ts");
    expect(problems).toEqual([]);
    const f = Object.fromEntries(schemas[0]!.fields.map((x) => [x.key, x]));
    expect(Object.keys(f)).toEqual(["speed", "lives", "alive", "title", "mode", "tint", "offset", "path", "names", "target", "gem", "player", "sound"]);
    expect(f.speed).toEqual({ key: "speed", type: "number", default: { t: "num", v: 5 }, min: 0, max: 10, step: 0.5, tooltip: "speed" });
    expect(f.lives).toMatchObject({ type: "int", min: -3 });
    expect(f.title!.default).toEqual({ t: "str", v: "Hello 'world'" });
    expect(f.mode).toMatchObject({ type: "enum", options: ["a", "b"], default: { t: "ident", v: "a" } });
    expect(f.offset).toMatchObject({ type: "vec2", default: { t: "vec", x: 1, y: -2 } });
    expect(f.path).toMatchObject({ type: "list", of: "number", default: { t: "list", items: [{ t: "num", v: 1 }, { t: "num", v: 2.5 }, { t: "num", v: -3 }] } });
    expect(f.names).toMatchObject({ type: "list", of: "text" });
    expect(f.gem!.default).toEqual({ t: "ident", v: "Gem" });
    expect(f.player!.default).toEqual({ t: "ident", v: "Player" });
    expect(f.target!.default).toEqual({ t: "ident", v: "" });
    expect(f.sound!.default).toEqual({ t: "str", v: "" });
  });

  it("reports fields it cannot type, finds several classes, ignores other classes", () => {
    const src = `class A extends Component { @field() x; }
class B extends Component { @field() y = 1 }
class C { @field() z = 1; }
class D extends Other { @field() w = 1; }`;
    const { schemas, problems } = scanScript(src, "./s.ts");
    expect(schemas.map((s) => s.type)).toEqual(["A", "B", "D"]);
    expect(problems).toEqual([{ line: 1, message: "field `x` has no initializer to infer a type from" }]);
    expect(schemas[1]!.fields).toHaveLength(1);
  });

  it("never throws on arbitrary text and always terminates", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (s) => {
        const r = scanScript(s, "./x.ts");
        expect(Array.isArray(r.schemas)).toBe(true);
      }),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.array(fc.constantFrom("class A extends Component {", "@field(", "{", "}", "(", ")", "=", ";", "x", "1", '"s"', "`t`", "\n", "<", ">", ":", "/*", "*/", "//"), { maxLength: 60 }), (parts) => {
        scanScript(parts.join(" "), "./x.ts");
        tokenize(parts.join(""));
      }),
      { numRuns: 300 },
    );
  });
});
