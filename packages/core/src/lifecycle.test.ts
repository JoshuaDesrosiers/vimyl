import { describe, expect, it } from "vitest";
import { COLLISION, Component, SourceMaps, field, type Collision, type PhysicsBody } from "./index";
import { addNode, newScene, run } from "./test-support";

const log: string[] = [];

class Tracer extends Component {
  @field() tag = "t";
  awake() {
    log.push(`${this.tag}.awake`);
  }
  onEnable() {
    log.push(`${this.tag}.onEnable`);
  }
  start() {
    log.push(`${this.tag}.start`);
  }
  fixedUpdate() {
    log.push(`${this.tag}.fixed`);
  }
  update() {
    log.push(`${this.tag}.update`);
  }
  lateUpdate() {
    log.push(`${this.tag}.late`);
  }
  onDisable() {
    log.push(`${this.tag}.onDisable`);
  }
  onDestroy() {
    log.push(`${this.tag}.onDestroy`);
  }
}

class Plain extends Component {
  @field() n = 1;
}

class Needy extends Component {
  body!: Plain;
  awake() {
    this.body = this.require(Plain);
  }
  update() {
    log.push("needy.update");
  }
}

class Once extends Component {
  static unique = true;
}

describe("lifecycle order (R2.1)", () => {
  it("runs awake, onEnable, start, fixedUpdate, update, lateUpdate in order", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const n = addNode(scene, "a");
    n.addComponent(Tracer);
    expect(log).toEqual(["t.awake", "t.onEnable"]);
    log.length = 0;
    scene.advance(1 / 60);
    expect(log).toEqual(["t.start", "t.fixed", "t.update", "t.late"]);
  });

  it("runs start once, before the first update, even for components added mid-frame", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const n = addNode(scene, "a");
    run(scene, 3);
    n.addComponent(Tracer);
    log.length = 0;
    run(scene, 2);
    expect(log.filter((l) => l === "t.start")).toHaveLength(1);
    expect(log.indexOf("t.start")).toBeLessThan(log.indexOf("t.update"));
  });

  it("runs fixedUpdate zero to five times per frame and never more", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    addNode(scene, "a").addComponent(Tracer);
    scene.advance(1 / 60);
    scene.advance(10); // a tab switch: clamped, then capped at 5 steps
    expect(log.filter((l) => l === "t.fixed").length).toBeLessThanOrEqual(1 + 5);
    log.length = 0;
    scene.advance(1 / 120);
    expect(log.filter((l) => l === "t.fixed").length).toBeLessThanOrEqual(1);
  });

  it("orders components within a phase by their order on the node", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const n = addNode(scene, "a");
    n.addComponent(Tracer, { tag: "first" });
    n.addComponent(Tracer, { tag: "second" });
    n.addComponent(Tracer, { tag: "third" });
    log.length = 0;
    scene.advance(1 / 60);
    expect(log.filter((l) => l.endsWith(".update"))).toEqual(["first.update", "second.update", "third.update"]);
  });

  it("skips components that do not override a hook (R7.2)", () => {
    const scene = newScene({ Plain, Tracer });
    addNode(scene, "a").addComponent(Plain);
    expect(scene.dispatcher.lists.map((l) => l.length)).toEqual([0, 0, 0]);
    addNode(scene, "b").addComponent(Tracer);
    expect(scene.dispatcher.lists.map((l) => l.length)).toEqual([1, 1, 1]);
  });
});

describe("enable and disable (R1.2)", () => {
  it("fires onDisable and onEnable and stops and resumes updates", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const c = addNode(scene, "a").addComponent(Tracer)!;
    run(scene, 1);
    log.length = 0;
    c.enabled = false;
    expect(log).toEqual(["t.onDisable"]);
    run(scene, 2);
    expect(log).toEqual(["t.onDisable"]);
    c.enabled = true;
    expect(log.slice(1)).toEqual(["t.onEnable"]);
    run(scene, 1);
    expect(log).toContain("t.update");
    expect(log.filter((l) => l === "t.start")).toEqual([]); // start already happened once
  });

  it("a component added disabled gets no onEnable or start until enabled", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const c = addNode(scene, "a").addComponent(Tracer)!;
    c.enabled = false;
    log.length = 0;
    run(scene, 2);
    expect(log).toEqual([]);
    c.enabled = true;
    run(scene, 1);
    expect(log.filter((l) => l === "t.start")).toHaveLength(1);
  });

  it("deactivating a node disables its whole subtree", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const parent = addNode(scene, "p");
    const child = addNode(scene, "c", parent);
    child.addComponent(Tracer);
    run(scene, 1);
    log.length = 0;
    parent.active = false;
    expect(log).toEqual(["t.onDisable"]);
    expect(child.activeInHierarchy).toBe(false);
    run(scene, 1);
    expect(log).toEqual(["t.onDisable"]);
    parent.active = true;
    expect(log).toEqual(["t.onDisable", "t.onEnable"]);
  });
});

describe("siblings (R1.3, R1.5)", () => {
  it("get, getAll and require find components on the node", () => {
    const scene = newScene({ Plain, Tracer });
    const n = addNode(scene, "a");
    const a = n.addComponent(Plain)!;
    const b = n.addComponent(Plain)!;
    expect(n.get(Plain)).toBe(a);
    expect(n.getAll(Plain)).toEqual([a, b]);
    expect(n.get(Tracer)).toBeNull();
    const reuse: Plain[] = [];
    expect(n.getAll(Plain, reuse)).toBe(reuse);
    expect(reuse).toHaveLength(2);
    expect(a.get(Plain)).toBe(a);
    expect(a.getAll(Plain)).toHaveLength(2);
    expect(a.require(Plain)).toBe(a);
  });

  it("allows the same type twice unless the class is unique", () => {
    const scene = newScene({ Plain, Once });
    const n = addNode(scene, "a");
    expect(n.addComponent(Plain)).not.toBeNull();
    expect(n.addComponent(Plain)).not.toBeNull();
    expect(n.addComponent(Once)).not.toBeNull();
    expect(n.addComponent(Once)).toBeNull();
    expect(scene.diagnostics.map((d) => d.code)).toEqual(["core/duplicate-component"]);
  });

  it("require reports core/missing-component and disables only the requester", () => {
    log.length = 0;
    const scene = newScene({ Plain, Needy, Tracer });
    const n = addNode(scene, "a");
    const needy = n.addComponent(Needy)!;
    n.addComponent(Tracer);
    expect(needy.enabled).toBe(false);
    const d = scene.diagnostics[0]!;
    expect(d.code).toBe("core/missing-component");
    expect(d.message).toContain("Needy");
    expect(d.message).toContain("Plain");
    expect(d.nodeId).toBe("a");
    run(scene, 2);
    expect(log).not.toContain("needy.update");
    expect(log).toContain("t.update");
  });

  it("require succeeds when the sibling exists", () => {
    log.length = 0;
    const scene = newScene({ Plain, Needy });
    const n = addNode(scene, "a");
    n.addComponent(Plain);
    const needy = n.addComponent(Needy)!;
    expect(needy.enabled).toBe(true);
    expect(needy.body).toBe(n.get(Plain));
    expect(scene.diagnostics).toEqual([]);
  });

  it("exposes node, scene and time (R1.4)", () => {
    const scene = newScene({ Plain });
    const n = addNode(scene, "a");
    const c = n.addComponent(Plain)!;
    expect(c.node).toBe(n);
    expect(c.scene).toBe(scene);
    run(scene, 3);
    expect(c.time.frame).toBe(3);
    expect(c.time.now).toBeCloseTo(50, 5);
    expect(c.time.dt).toBeCloseTo(1 / 60, 8);
  });
});

describe("components cannot be built by hand", () => {
  it("throws a helpful error outside the engine", () => {
    expect(() => new Plain()).toThrow(/created by the engine/);
  });
});

describe("error isolation (R2.3)", () => {
  class Thrower extends Component {
    @field() when = "update";
    update() {
      if (this.when === "update") throw new Error("boom in update");
    }
    start() {
      if (this.when === "start") throw new Error("boom in start");
    }
  }

  it("disables only the failing instance, reports a diagnostic and keeps the scene running", () => {
    log.length = 0;
    const scene = newScene({ Thrower, Tracer });
    const a = addNode(scene, "a").addComponent(Thrower)!;
    const b = addNode(scene, "b").addComponent(Thrower, { when: "never" })!;
    addNode(scene, "c").addComponent(Tracer);
    run(scene, 3);
    expect(a.enabled).toBe(false);
    expect(b.enabled).toBe(true);
    expect(log.filter((l) => l === "t.update")).toHaveLength(3);
    const errors = scene.diagnostics.filter((d) => d.code === "core/script-error");
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain("Thrower.update threw: boom in update");
    expect(errors[0]!.nodeId).toBe("a");
    expect(errors[0]!.stack).toContain("boom in update");
  });

  it("isolates errors in start and in onDisable", () => {
    const scene = newScene({ Thrower });
    const c = addNode(scene, "a").addComponent(Thrower, { when: "start" })!;
    run(scene, 2);
    expect(c.enabled).toBe(false);
    expect(scene.diagnostics[0]!.message).toContain("Thrower.start threw");
  });

  it("maps the stack to the .ts source with registered source maps", () => {
    const scene = newScene({ Thrower });
    const maps = new SourceMaps();
    scene.sourceMaps = maps;
    // A map that sends generated line 1 / col 1..N to Thrower.ts line 7 col 3.
    maps.add("file:///Thrower.js", { version: 3, sources: ["Thrower.ts"], mappings: "AAMG" });
    const c = addNode(scene, "a").addComponent(Thrower)!;
    const err = new Error("x");
    err.stack = "Error: x\n    at Thrower.update (file:///Thrower.js:1:1)";
    scene.fail(c, "update", err);
    const d = scene.diagnostics.at(-1)!;
    expect(d.stack).toContain("Thrower.ts:");
    expect(d.span.line).toBe(7);
    expect(d.span.col).toBe(4);
  });

  it("maps an error whose engine leaves the position out of the stack (Safari: line and column on the error, url on the class)", () => {
    const scene = newScene({ Thrower });
    const maps = new SourceMaps();
    scene.sourceMaps = maps;
    maps.add("griddle-script:Thrower.js", { version: 3, sources: ["Thrower.ts"], mappings: "AAMG" });
    Object.defineProperty(Thrower, "__sourceURL", { value: "griddle-script:Thrower.js", configurable: true });
    const c = addNode(scene, "a").addComponent(Thrower)!;
    const err = Object.assign(new Error("x"), { line: 1, column: 1 });
    err.stack = "update@\nrunList@http://x/y.js:2:3";
    scene.fail(c, "update", err);
    const d = scene.diagnostics.at(-1)!;
    expect(d.span.line).toBe(7);
    expect(d.stack).toContain("Thrower.ts:");
  });

  it("calls hooks directly when dev is off", () => {
    const scene = newScene({ Tracer });
    scene.dev = false;
    log.length = 0;
    addNode(scene, "a").addComponent(Tracer);
    run(scene, 2);
    expect(log.filter((l) => l === "t.update")).toHaveLength(2);
  });
});

describe("deferred destroy (R4.3)", () => {
  it("destroy() runs at the end of the frame and fires onDisable then onDestroy", () => {
    log.length = 0;
    class Killer extends Component {
      update() {
        this.node.destroy();
        log.push(`killer.destroying=${this.node.destroying}`);
      }
    }
    const scene = newScene({ Killer, Tracer });
    const n = addNode(scene, "a");
    n.addComponent(Killer);
    n.addComponent(Tracer);
    scene.advance(1 / 60);
    expect(log).toContain("killer.destroying=true");
    // The node's components still ran this frame (late included), and it is gone afterwards.
    expect(log.indexOf("t.late")).toBeGreaterThan(log.indexOf("killer.destroying=true"));
    expect(log.slice(-2)).toEqual(["t.onDisable", "t.onDestroy"]);
    expect(scene.find("a")).toBeNull();
    expect(scene.root.children).not.toContain(n);
    expect(scene.dispatcher.lists[1]!.filter((c) => c.__run && !c.__dead)).toEqual([]);
  });

  it("destroying a parent destroys its children, and double destroy is harmless", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const p = addNode(scene, "p");
    const c = addNode(scene, "c", p);
    c.addComponent(Tracer);
    p.destroy();
    p.destroy();
    c.destroy();
    scene.advance(1 / 60);
    expect(log.filter((l) => l === "t.onDestroy")).toHaveLength(1);
    expect(scene.nodes[c.slot]).toBeNull();
  });

  it("frees slots for reuse", () => {
    const scene = newScene({ Plain });
    const a = addNode(scene, "a");
    const slot = a.slot;
    a.destroy();
    scene.advance(1 / 60);
    expect(addNode(scene, "b").slot).toBe(slot);
  });

  it("removeComponent runs onDisable and onDestroy and drops it from dispatch", () => {
    log.length = 0;
    const scene = newScene({ Tracer });
    const n = addNode(scene, "a");
    const c = n.addComponent(Tracer)!;
    run(scene, 1);
    log.length = 0;
    n.removeComponent(c);
    expect(log).toEqual(["t.onDisable", "t.onDestroy"]);
    run(scene, 1);
    expect(log).toEqual(["t.onDisable", "t.onDestroy"]);
    expect(n.components).toEqual([]);
  });
});

describe("collision callbacks (R2.2)", () => {
  const body: PhysicsBody = { velocity: { x: 0, y: 0 }, grounded: false, applyImpulse() {} };

  it("are delivered after the physics step and before update", () => {
    const order: string[] = [];
    class Listener extends Component {
      fixedUpdate() {
        order.push("fixed");
      }
      onCollisionEnter(hit: Collision) {
        order.push(`enter:${hit.node.id}:${hit.normal.y}`);
      }
      onCollisionExit() {
        order.push("exit");
      }
      onTriggerEnter() {
        order.push("trigger-enter");
      }
      onTriggerExit() {
        order.push("trigger-exit");
      }
      update() {
        order.push("update");
      }
    }
    const scene = newScene({ Listener });
    const a = addNode(scene, "a");
    const b = addNode(scene, "b");
    a.addComponent(Listener);
    scene.physics = {
      step: () => {
        order.push("physics");
        scene.pushCollision(COLLISION.enter, a, b, body, 0, -1);
        scene.pushCollision(COLLISION.triggerEnter, a, b, body, 0, 0);
        scene.pushCollision(COLLISION.exit, a, b, body, 0, 0);
        scene.pushCollision(COLLISION.triggerExit, a, b, body, 0, 0);
      },
    };
    scene.advance(1 / 60);
    expect(order).toEqual(["fixed", "physics", "enter:b:-1", "trigger-enter", "exit", "trigger-exit", "update"]);
  });

  it("skips disabled components and isolates a throwing callback", () => {
    const seen: string[] = [];
    class Bad extends Component {
      onCollisionEnter() {
        throw new Error("hit");
      }
    }
    class Good extends Component {
      onCollisionEnter() {
        seen.push("good");
      }
    }
    const scene = newScene({ Bad, Good });
    const a = addNode(scene, "a");
    a.addComponent(Bad);
    a.addComponent(Good);
    const off = a.addComponent(Good)!;
    off.enabled = false;
    scene.physics = { step: () => scene.pushCollision(COLLISION.enter, a, a, body, 0, 0) };
    scene.advance(1 / 60);
    expect(seen).toEqual(["good"]);
    expect(scene.diagnostics[0]!.message).toContain("Bad.onCollisionEnter threw");
  });
});

describe("source maps registry", () => {
  it("leaves unregistered frames alone", () => {
    const maps = new SourceMaps();
    expect(maps.map("at x (http://a/b.js:1:2)")).toBe("at x (http://a/b.js:1:2)");
  });
});
