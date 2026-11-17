/** Task 8, R5.2: server rendering is an empty sized container, and it is safe (no DOM, no effects, no warnings). */
import fc from "fast-check";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const tryMount = vi.fn();
vi.mock("@griddle/runtime", () => ({ tryMount: (...args: unknown[]) => tryMount(...args) }));

const { Griddle, diffData } = await import("./index");

describe("<Griddle /> on the server", () => {
  it("renders an empty container with the size it was given and does not start a player", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const html = renderToString(<Griddle src="/hud.grdb" width={480} height="320px" className="hud" style={{ border: "1px solid" }} />);
    expect(html).toBe('<div data-griddle="" class="hud" style="width:480px;height:320px;border:1px solid"></div>');
    expect(tryMount).not.toHaveBeenCalled();
    // `useLayoutEffect` does not warn on the server: the component picks the right hook.
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("renders the same markup whatever the source is (text, bundle object, bytes, URL)", () => {
    const empty = renderToString(<Griddle src="/a.grdb" />);
    expect(empty).toBe('<div data-griddle=""></div>');
    for (const src of ["griddle 1\nartboard A 4x4 {\n}\n", new URL("https://example.com/a.grdb"), new Uint8Array(3), { v: 1 } as never]) {
      expect(renderToString(<Griddle src={src} />)).toBe(empty);
    }
    expect(tryMount).not.toHaveBeenCalled();
  });
});

describe("diffData", () => {
  it("lists exactly the fields that changed", () => {
    expect(diffData(undefined, undefined)).toBeNull();
    expect(diffData({ P: { hp: 1 } }, undefined)).toBeNull();
    expect(diffData({ P: { hp: 1 } }, { P: { hp: 1 } })).toBeNull();
    expect(diffData({ P: { hp: 1, score: 2 } }, { P: { hp: 5, score: 2 } })).toEqual({ P: { hp: 5 } });
    expect(diffData(undefined, { P: { hp: 1 } })).toEqual({ P: { hp: 1 } });
    expect(diffData({ P: { hp: 1 } }, { P: { hp: 1 }, Q: { x: "a" } })).toEqual({ Q: { x: "a" } });
    expect(diffData({ P: { hp: NaN } }, { P: { hp: NaN } })).toBeNull();
    expect(diffData({ P: { hp: 0 } }, { P: { hp: -0 } })).toEqual({ P: { hp: -0 } });
  });

  it("property: writing the diff over the previous data gives the next data", () => {
    const value = fc.oneof(fc.integer(), fc.string({ maxLength: 4 }), fc.boolean(), fc.double());
    const data = fc.dictionary(fc.constantFrom("P", "Q", "R"), fc.dictionary(fc.constantFrom("a", "b", "c"), value));
    fc.assert(
      fc.property(data, data, (prev, next) => {
        const diff = diffData(prev, next);
        const applied: Record<string, Record<string, unknown>> = JSON.parse(JSON.stringify({})) as Record<string, Record<string, unknown>>;
        for (const [n, props] of Object.entries(prev)) applied[n] = { ...props };
        for (const [n, props] of Object.entries(diff ?? {})) applied[n] = { ...applied[n], ...props };
        for (const [n, props] of Object.entries(next)) for (const [k, v] of Object.entries(props)) expect(Object.is(applied[n]![k], v)).toBe(true);
        // And nothing is written that was already there.
        for (const [n, props] of Object.entries(diff ?? {})) for (const [k, v] of Object.entries(props)) expect(prev[n] !== undefined && Object.prototype.hasOwnProperty.call(prev[n], k) && Object.is(prev[n]![k], v)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
