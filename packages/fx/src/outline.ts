/** `Outline`: a 1 px outline around everything that is not background. */
import { fields } from "@griddle/core";
import { OutlinePass } from "@griddle/render";
import { PostEffect } from "./post-effect";
import type { PassContext } from "./state";

/**
 * Draws a 1 px outline in `color` (a palette char) around every non-background pixel. A pixel is background when
 * it equals the color the camera clears to.
 *
 * @example
 * // grd: Outline { color: p }
 */
export class Outline extends PostEffect {
  static {
    fields(this, { color: { type: "color" } });
  }
  color = "p";
  readonly pass = new OutlinePass();

  sync(ctx: PassContext): void {
    const p = this.pass;
    // Each only when it changed: copying a number between two objects can cost a heap number every frame.
    if (p.background !== ctx.bg[0]) p.background = ctx.bg[0]!;
    const c = ctx.color(this.color.charCodeAt(0));
    if (c < 0) {
      ctx.warnOnce(`color:${this.color}`, "fx/unknown-color", `Outline on \`${this.node.id}\` uses color \`${this.color}\`, which no palette defines; it draws white`, this.node, "Outline", "use a palette char");
      if (p.color !== 0xffffffff) p.color = 0xffffffff;
    } else {
      const ink = ctx.assets.lutRow(c >> 8)[c & 255]!;
      if (p.color !== ink) p.color = ink;
    }
  }
}

