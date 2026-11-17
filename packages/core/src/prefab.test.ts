import { describe, expect, it } from "vitest";
import { Component, ComponentRegistry, field, type Prefab, type SceneNode } from "./index";
import { loadSource, run } from "./test-support";

const log: string[] = [];

class Coin extends Component {
  @field({ min: 0 }) value = 1;
  @field({ type: "node" }) shine!: SceneNode | null;
  @field({ type: "list", of: "number" }) bonus = [1];
  @field() offset = { x: 0, y: 0 };
  private started = 0;
  awake() {
    log.push(`coin.awake:${this.node.id}`);
  }
  start() {
    this.started++;
    log.push("coin.start");
  }
  onDestroy() {
    log.push("coin.onDestroy");
  }
  get startedCount() {
    return this.started;
  }
}

class Wobble extends Component {
  @field() amount = 2;
}

class Dropper extends Component {
  @field({ type: "prefab" }) coin!: Prefab;
  update() {
    this.coin.spawn({ parent: this.node, x: 3, y: 4 });
  }
}

const SRC = `griddle 1
artboard A 96x64 {
  group entities { Dropper disabled { } }
}
prefab Coin: coin {
  Coin { value: 5  shine: shine  bonus: [3, 4]  offset: 2,3 }
  Wobble { }
  sprite shine: shine at 1,1 {
    Wobble { amount: 9 }
  }
}
`;

function setup() {
  const registry = new ComponentRegistry();
  registry.registerModule({ Coin, Wobble, Dropper });
  const result = loadSource(SRC, registry);
  const coin = result.scene.prefabs.get("Coin")!;
  return { ...result, coin, entities: result.scene.find("entities")! };
}

describe("prefabs (R4.1)", () => {
  it("spawn instantiates the template with copied field values, position and parent", () => {
    const { scene, coin, entities } = setup();
    const node = coin.spawn({ parent: entities, x: 10, y: 20 });
    expect(node.parent).toBe(entities);
    expect([node.x, node.y]).toEqual([10, 20]);
    expect(node.sprite).toBe("coin");
    expect(node.activeInHierarchy).toBe(true);
    const c = node.get(Coin)!;
    expect(c.value).toBe(5);
    expect(c.bonus).toEqual([3, 4]);
    expect(c.offset).toEqual({ x: 2, y: 3 });
    expect(node.get(Wobble)!.amount).toBe(2);
    expect(node.find("shine")!.get(Wobble)!.amount).toBe(9);
    // Reference fields resolve inside the instance first.
    expect(c.shine).toBe(node.find("shine"));
    expect(scene.diagnostics).toEqual([]);
  });

  it("spawns into the scene root by default and does not share state between instances", () => {
    const { scene, coin } = setup();
    const a = coin.spawn();
    const b = coin.spawn();
    expect(a.parent).toBe(scene.root);
    expect(a).not.toBe(b);
    a.get(Coin)!.value = 99;
    a.get(Coin)!.bonus.push(7);
    a.get(Coin)!.offset.x = 100;
    expect(b.get(Coin)!.value).toBe(5);
    expect(b.get(Coin)!.bonus).toEqual([3, 4]);
    expect(b.get(Coin)!.offset.x).toBe(2);
    expect(b.find("shine")).not.toBe(a.find("shine"));
    expect(b.get(Coin)!.shine).toBe(b.find("shine"));
  });

  it("applies field overrides: bare names hit every component that has the field, Type.field one type", () => {
    const { scene, coin } = setup();
    const n = coin.spawn({ value: 50, "Wobble.amount": 7 });
    expect(n.get(Coin)!.value).toBe(50);
    expect(n.get(Wobble)!.amount).toBe(7);
    expect(scene.diagnostics).toEqual([]);
    coin.spawn({ nope: 1 });
    coin.spawn({ value: "not a number" });
    expect(scene.diagnostics.map((d) => d.code)).toEqual(["core/unknown-field", "core/field-coerce"]);
  });

  it("is usable from a script field of type prefab", () => {
    const { scene, entities } = setup();
    const dropper = entities.get(Dropper)!;
    expect(dropper.coin.name).toBe("Coin"); // resolved by the capitalized field name
    dropper.enabled = true;
    run(scene, 3);
    expect(entities.children.length).toBeGreaterThanOrEqual(2);
    expect(entities.children[0]!.x).toBe(3);
  });
});

describe("pooling (R4.2)", () => {
  it("returns destroyed instances to the pool and reuses them, resetting every field", () => {
    const { scene, coin, entities } = setup();
    const a = coin.spawn({ parent: entities, x: 1, y: 2 });
    run(scene, 1);
    const slot = a.slot;
    const c = a.get(Coin)!;
    c.value = 77;
    c.bonus.push(9);
    c.offset.y = 55;
    a.x = 400;
    a.get(Wobble)!.enabled = false;
    log.length = 0;
    a.destroy();
    expect(a.parent).toBe(entities); // deferred
    scene.advance(1 / 60);
    expect(log).toContain("coin.onDestroy");
    expect(a.parent).toBeNull();
    expect(a.pooled).toBe(true);
    expect(a.activeInHierarchy).toBe(false);
    expect(entities.children).not.toContain(a);
    expect(coin.pool).toEqual([a]);

    log.length = 0;
    const b = coin.spawn({ parent: entities, x: 5, y: 6 });
    expect(b).toBe(a);
    expect(b.slot).toBe(slot);
    expect(coin.pool).toEqual([]);
    expect([b.x, b.y]).toEqual([5, 6]);
    expect(b.get(Coin)!.value).toBe(5);
    expect(b.get(Coin)!.bonus).toEqual([3, 4]);
    expect(b.get(Coin)!.offset).toEqual({ x: 2, y: 3 });
    expect(b.get(Wobble)!.enabled).toBe(true);
    expect(log).toContain(`coin.awake:Coin`);
    log.length = 0;
    run(scene, 1);
    expect(log).toContain("coin.start"); // start runs again for the reused instance
  });

  it("keeps the same nodes and component objects across reuse, so steady state creates nothing", () => {
    const { scene, coin } = setup();
    const first = coin.spawn();
    const seen = new Set<SceneNode>();
    for (let i = 0; i < 20; i++) {
      const n = coin.spawn();
      seen.add(n);
      n.destroy();
      scene.advance(1 / 60);
    }
    expect(seen.size).toBe(1);
    expect(scene.nodes.filter((n) => n !== null && n.owner === coin)).toHaveLength(2);
    const comps = [...first.components];
    first.destroy();
    scene.advance(1 / 60);
    const again = coin.spawn();
    expect(coin.pool).toHaveLength(1);
    expect(again.components).toHaveLength(2);
    expect(comps).toHaveLength(2);
  });
  it("an instance that lost a part on its own is freed, not pooled", () => {
    const { scene, coin } = setup();
    const a = coin.spawn();
    a.find("shine")!.destroy();
    scene.advance(1 / 60);
    a.destroy();
    scene.advance(1 / 60);
    expect(coin.pool).toEqual([]);
    expect(scene.nodes[a.slot]).toBeNull();
    const b = coin.spawn();
    expect(b.find("shine")).not.toBeNull(); // a fresh, complete instance
  });

  it("destroying the parent of an instance frees it with the rest", () => {
    const { scene, coin, entities } = setup();
    const a = coin.spawn({ parent: entities });
    entities.destroy();
    scene.advance(1 / 60);
    expect(scene.nodes[a.slot]).toBeNull();
    expect(coin.pool).toEqual([]);
  });

  it("a pooled instance ignores a late destroy()", () => {
    const { scene, coin } = setup();
    const a = coin.spawn();
    a.destroy();
    scene.advance(1 / 60);
    a.destroy();
    scene.advance(1 / 60);
    expect(coin.pool).toEqual([a]);
  });

  it("spawn then destroy in the same frame does not leak or double-pool", () => {
    const { scene, coin } = setup();
    const a = coin.spawn();
    a.destroy();
    a.destroy();
    scene.advance(1 / 60);
    expect(coin.pool).toEqual([a]);
  });
});
