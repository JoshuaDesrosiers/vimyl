import { Component, field, rand, chance, type Prefab } from "@griddle/engine";

/** Spawns gems from the sky and bats from the right edge. */
export class Spawner extends Component {
  @field() intervalMin = 700;                       // ms
  @field() intervalMax = 1300;
  @field({ min: 0, max: 1 }) batChance = 0.35;
  @field({ type: "prefab" }) gem!: Prefab;
  @field({ type: "prefab" }) bat!: Prefab;

  private next = 0;

  update() {
    if (this.time.now < this.next) return;
    this.next = this.time.now + rand(this.intervalMin, this.intervalMax);
    const w = this.scene.camera.width;
    if (chance(this.batChance)) this.bat.spawn({ parent: this.node, x: w, y: rand(38, 46) });
    else this.gem.spawn({ parent: this.node, x: rand(4, w - 8), y: -6 });
  }
}
