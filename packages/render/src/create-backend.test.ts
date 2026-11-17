import { describe, expect, it } from "vitest";
import { BackendUnavailableError, createBackend, probeWebGL2 } from "./create-backend";
import { FakeCanvas, fakeEnv } from "./test-fakes";

describe("createBackend (R1.2)", () => {
  it("auto picks WebGL2 when it is available", () => {
    const c = new FakeCanvas();
    expect(createBackend(c.el, { env: fakeEnv(c) }).kind).toBe("webgl2");
  });

  it("auto falls back to Canvas2D when WebGL2 is refused", () => {
    const c = new FakeCanvas();
    c.refuse.add("webgl2");
    expect(createBackend(c.el, { env: fakeEnv(c) }).kind).toBe("canvas2d");
  });

  it("an explicit choice forces that backend", () => {
    const a = new FakeCanvas();
    expect(createBackend(a.el, { backend: "canvas2d", env: fakeEnv(a) }).kind).toBe("canvas2d");
    expect(a.gl).toBeNull();
    const b = new FakeCanvas();
    expect(createBackend(b.el, { backend: "webgl2" }).kind).toBe("webgl2");
  });

  it("a forced backend that the platform lacks throws a typed error", () => {
    const c = new FakeCanvas();
    c.refuse.add("webgl2");
    expect(() => createBackend(c.el, { backend: "webgl2" })).toThrow(BackendUnavailableError);
    const d = new FakeCanvas();
    d.refuse.add("2d");
    expect(() => createBackend(d.el, { backend: "canvas2d", env: fakeEnv(d) })).toThrow(/2D context/);
  });

  it("auto with nothing available throws too", () => {
    const c = new FakeCanvas();
    c.refuse.add("webgl2");
    c.refuse.add("2d");
    expect(() => createBackend(c.el)).toThrow(BackendUnavailableError);
  });

  it("probing needs no DOM in a headless runtime and says yes", () => {
    expect(probeWebGL2()).toBe(true);
  });
});
