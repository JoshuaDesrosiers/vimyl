import { Component, field, type DataRef } from "@griddle/engine";

/**
 * Demo component (not built in): drives `Player.trail`, which a second progress node (`hp_trail`, red, behind `hp_fill`)
 * is bound to. When hp drops, the trail holds for `hold` ms, then shrinks toward hp at `rate` percent per second.
 */
export class DamageTrail extends Component {
  @field({ min: 0 }) hold = 350;                    // ms
  @field({ min: 1 }) rate = 45;                     // % of the bar per second
  @field({ type: "data" }) player!: DataRef<"Player">;

  private lastHp = 0;
  private droppedAt = 0;

  start() {
    this.lastHp = this.player.hp;
    this.player.trail = this.player.hp;
  }

  update(dt: number) {
    const hp = this.player.hp;
    if (hp < this.lastHp) this.droppedAt = this.time.now;
    this.lastHp = hp;
    if (this.player.trail <= hp) this.player.trail = hp;           // heals snap
    else if (this.time.now - this.droppedAt > this.hold)
      this.player.trail = Math.max(hp, this.player.trail - this.rate * dt);
  }
}