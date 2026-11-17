/** Settings (R4.1, R4.2): persistence with a storage that may throw, remapping, speed, and untrusted stored data. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_ACTIONS, InputState } from "@griddle/core";
import { A11ySettings, GAME_SPEED_MAX, GAME_SPEED_MIN, sanitizeAxis, sanitizeBinding, type SettingKey, type SettingsData } from "./settings";
import { MemoryStorage } from "./test-support";

const make = (storage: MemoryStorage | null = new MemoryStorage(), gameId = "g"): A11ySettings => new A11ySettings({ gameId, storage });

describe("persistence", () => {
  it("saves under griddle:<gameId>:settings and reads back what was saved", () => {
    const storage = new MemoryStorage();
    const s = make(storage, "ghost-hud");
    expect(s.storageKey).toBe("griddle:ghost-hud:settings");
    s.gameSpeed = 0.75;
    s.highContrast = true;
    s.holdToToggle = true;
    s.pauseOnBlur = false;
    s.reducedMotion = "on";
    s.remap("jump", { keys: ["KeyX"], buttons: [1] });
    s.remapAxis("x", { neg: ["KeyJ"] });
    expect([...storage.data.keys()]).toEqual(["griddle:ghost-hud:settings"]);
    const back = make(storage, "ghost-hud");
    expect(back.toJSON()).toEqual(s.toJSON());
    expect(back.gameSpeed).toBe(0.75);
    expect(back.bindingOf("jump")).toEqual({ keys: ["KeyX"], buttons: [1] });
    expect(back.axisOf("x").neg).toEqual(["KeyJ"]);
    expect(back.axisOf("x").pos).toEqual(["ArrowRight", "KeyD"]);
  });

  it("games do not share settings", () => {
    const storage = new MemoryStorage();
    make(storage, "a").gameSpeed = 0.5;
    expect(make(storage, "b").gameSpeed).toBe(1);
  });

  it("storage that throws (blocked, full, sandboxed) falls back to memory: the settings still work", () => {
    const storage = new MemoryStorage();
    storage.fail = true;
    const s = make(storage);
    expect(s.storageFailed).toBe(true);
    s.gameSpeed = 0.6;
    s.remap("jump", { keys: ["KeyX"] });
    expect(s.gameSpeed).toBe(0.6);
    expect(s.bindingOf("jump")).toEqual({ keys: ["KeyX"] });
    expect(s.save()).toBe(false);
    storage.fail = false;
    expect(s.save()).toBe(true);
    expect(make(storage).gameSpeed).toBe(0.6);
  });

  it("no storage at all (null) is fine, and so is a global localStorage whose getter throws", () => {
    const s = make(null);
    s.gameSpeed = 0.7;
    expect(s.gameSpeed).toBe(0.7);
    expect(s.save()).toBe(false);
    const g = globalThis as { localStorage?: unknown };
    const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
    try {
      const sandboxed = new A11ySettings({ gameId: "x" });
      sandboxed.highContrast = true;
      expect(sandboxed.highContrast).toBe(true);
    } finally {
      if (had !== undefined) Object.defineProperty(globalThis, "localStorage", had);
      else delete g.localStorage;
    }
  });

  it("property: any valid settings survive save and load", () => {
    fc.assert(
      fc.property(
        fc.record({
          speed: fc.double({ min: 0.5, max: 1, noNaN: true }),
          hc: fc.boolean(),
          toggle: fc.boolean(),
          pause: fc.boolean(),
          motion: fc.constantFrom<"auto" | "on" | "off">("auto", "on", "off"),
          remaps: fc.array(fc.tuple(fc.constantFrom("jump", "action", "pause", "custom"), fc.constantFrom("KeyQ", "KeyE", "Tab"), fc.array(fc.integer({ min: 0, max: 15 }), { maxLength: 2 })), { maxLength: 4 }),
        }),
        (v) => {
          const storage = new MemoryStorage();
          const s = make(storage);
          s.gameSpeed = v.speed;
          s.highContrast = v.hc;
          s.holdToToggle = v.toggle;
          s.pauseOnBlur = v.pause;
          s.reducedMotion = v.motion;
          for (const [name, key, buttons] of v.remaps) s.remap(name, { keys: [key], buttons });
          const back = make(storage);
          expect(back.toJSON()).toEqual(s.toJSON());
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("what comes back from storage is untrusted", () => {
  const load = (raw: string): SettingsData => {
    const storage = new MemoryStorage();
    storage.data.set("griddle:g:settings", raw);
    return make(storage).toJSON();
  };

  it("garbage, wrong shapes and hostile keys leave the defaults and never throw", () => {
    for (const raw of ["", "not json", "null", "[]", "42", '"x"', "{", '{"actions":{"__proto__":{"keys":["A"]}}}', '{"gameSpeed":"fast"}']) {
      expect(() => load(raw), raw).not.toThrow();
    }
    expect(load("not json").gameSpeed).toBe(1);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
    expect(({} as { keys?: unknown }).keys).toBeUndefined();
  });

  it("clamps what is out of range and keeps the valid parts of a partly valid entry", () => {
    const d = load(JSON.stringify({ gameSpeed: 9, reducedMotion: "sometimes", highContrast: true, pauseOnBlur: "no", actions: { jump: { keys: ["KeyX"] }, bad: { keys: "KeyX" }, worse: { buttons: [99] } }, axes: { x: { neg: ["A"] } } }));
    expect(d.gameSpeed).toBe(GAME_SPEED_MAX);
    expect(load(JSON.stringify({ gameSpeed: -4 })).gameSpeed).toBe(GAME_SPEED_MIN);
    expect(d.reducedMotion).toBe("auto");
    expect(d.highContrast).toBe(true);
    expect(d.pauseOnBlur).toBe(true);
    expect(Object.keys(d.actions)).toEqual(["jump"]);
    expect(d.axes).toEqual({});
  });

  it("property: arbitrary JSON values never throw and always load into valid settings", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const d = load(JSON.stringify(value));
        expect(d.gameSpeed).toBeGreaterThanOrEqual(GAME_SPEED_MIN);
        expect(d.gameSpeed).toBeLessThanOrEqual(GAME_SPEED_MAX);
        expect(["auto", "on", "off"]).toContain(d.reducedMotion);
        for (const b of Object.values(d.actions)) expect(sanitizeBinding(b)).toEqual(b);
      }),
      { numRuns: 200 },
    );
  });

  it("sanitizeBinding and sanitizeAxis accept good input and refuse bad input", () => {
    expect(sanitizeBinding({ keys: ["KeyA", "KeyA"], pointer: [0] })).toEqual({ keys: ["KeyA"], pointer: [0] });
    expect(sanitizeBinding({})).toBeNull();
    expect(sanitizeBinding({ keys: [] })).toBeNull();
    expect(sanitizeBinding({ buttons: [1.5] })).toBeNull();
    expect(sanitizeBinding({ keys: Array(20).fill("A") })).toBeNull();
    expect(sanitizeBinding("jump")).toBeNull();
    expect(sanitizeAxis({ neg: ["A"], pos: ["D"], stick: 0, dpad: [14, 15] })).toEqual({ neg: ["A"], pos: ["D"], stick: 0, dpad: [14, 15] });
    expect(sanitizeAxis({ neg: ["A"], pos: ["D"], stick: 9, dpad: [14, 15] })).toBeNull();
    expect(sanitizeAxis({ neg: ["A"], pos: ["D"], stick: 0, dpad: [14] })).toBeNull();
  });
});

describe("settings", () => {
  it("game speed stays between 0.5 and 1; NaN and non-numbers are ignored", () => {
    const s = make();
    s.gameSpeed = 0.1;
    expect(s.gameSpeed).toBe(0.5);
    s.gameSpeed = 7;
    expect(s.gameSpeed).toBe(1);
    s.gameSpeed = Number.NaN;
    expect(s.gameSpeed).toBe(1);
    s.gameSpeed = "0.7" as unknown as number;
    expect(s.gameSpeed).toBe(1);
  });

  it("subscribers hear each setting that changes, once, and not when nothing changed", () => {
    const s = make();
    const heard: SettingKey[] = [];
    const stop = s.subscribe((k) => heard.push(k));
    s.gameSpeed = 1;
    s.gameSpeed = 0.9;
    s.highContrast = true;
    s.highContrast = true;
    s.reducedMotion = "on";
    s.remap("jump", { keys: ["KeyX"] });
    s.toggleActions = ["jump"];
    stop();
    s.gameSpeed = 0.8;
    expect(heard).toEqual(["gameSpeed", "highContrast", "reducedMotion", "actions", "toggleActions"]);
  });

  it("reset puts everything back and tells subscribers what moved", () => {
    const s = make();
    s.gameSpeed = 0.6;
    s.remap("jump", { keys: ["KeyX"] });
    const heard: SettingKey[] = [];
    s.subscribe((k) => heard.push(k));
    s.reset();
    expect(s.toJSON()).toEqual(make(null).toJSON());
    expect(heard.sort()).toEqual(["actions", "gameSpeed"]);
  });
});

describe("remapping (R4.1)", () => {
  it("a remapped action and axis reach the input state; unmapped ones keep the defaults", () => {
    const s = make();
    const input = new InputState();
    s.remap("jump", { keys: ["KeyX"], buttons: [1] });
    s.remapAxis("x", { neg: ["KeyJ"], pos: ["KeyL"] });
    s.applyTo(input);
    input.keyDown("KeyX");
    input.sample();
    expect(input.pressed("jump")).toBe(true);
    input.keyUp("KeyX");
    input.keyDown("Space");
    input.sample();
    expect(input.held("jump")).toBe(false);
    input.keyUp("Space");
    input.keyDown("KeyL");
    input.sample();
    expect(input.axis("x")).toBe(1);
    input.keyUp("KeyL");
    input.setPad([0, 0], [false, true]);
    input.sample();
    expect(input.held("jump")).toBe(true);
    input.releaseAll();
    input.keyDown("KeyZ");
    input.sample();
    expect(input.pressed("action")).toBe(true);
  });

  it("bindingOf falls back to the defaults, resetAction restores them, invalid bindings are refused", () => {
    const s = make();
    expect(s.bindingOf("jump")).toEqual(DEFAULT_ACTIONS.jump);
    expect(s.bindingOf("nothing")).toBeUndefined();
    expect(s.remap("jump", { keys: [] })).toBe(false);
    expect(s.remap("", { keys: ["A"] })).toBe(false);
    expect(s.remap("jump", { keys: ["KeyX"] })).toBe(true);
    expect(s.isRemapped("jump")).toBe(true);
    s.resetAction("jump");
    expect(s.isRemapped("jump")).toBe(false);
    expect(s.bindingOf("jump")).toEqual(DEFAULT_ACTIONS.jump);
    s.remapAxis("y", { stick: 3 });
    s.resetAxis("y");
    expect(s.axisOf("y").stick).toBe(1);
  });

  it("conflicts name the other actions and axes that use a key or button", () => {
    const s = make();
    expect(s.conflicts("action", { keys: ["Space"] })).toEqual(["jump"]);
    expect(s.conflicts("jump", { keys: ["Space"] })).toEqual([]);
    expect(s.conflicts("jump", { keys: ["ArrowLeft"] })).toEqual(["axis:x"]);
    expect(s.conflicts("jump", { buttons: [0] })).toEqual([]);
    expect(s.conflicts("action", { buttons: [0] })).toEqual(["jump"]);
    expect(s.conflicts("custom", { keys: ["KeyQ"] })).toEqual([]);
  });

  it("property: after any remaps, a key bound to an action presses exactly that action", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom("jump", "action", "pause"), fc.constantFrom("KeyQ", "KeyE", "KeyR", "KeyT")), { maxLength: 6 }), (remaps) => {
        const s = make(null);
        for (const [name, key] of remaps) s.remap(name, { keys: [key] });
        const input = new InputState();
        s.applyTo(input);
        for (const name of ["jump", "action", "pause"]) {
          const keys = s.bindingOf(name)!.keys!;
          input.releaseAll();
          input.keyDown(keys[0]!);
          input.sample();
          expect(input.held(name), name).toBe(true);
        }
      }),
      { numRuns: 60 },
    );
  });
});
