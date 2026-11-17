/** `PaletteLock`: snaps every pixel to the nearest color of a palette. */
import { fields } from "@griddle/core";
import { PaletteLockPass } from "@griddle/render";
import { PostEffect } from "./post-effect";
import type { PassContext } from "./state";

/** The palette names the inspector offers. Any palette of the file works too. */
export const PALETTE_LOCK_OPTIONS = ["artboard", "sweetie", "dusk", "swamp", "moss_mono"] as const;

/**
 * Quantizes the picture to `artboard` (the scene's first palette) or to a named palette of the file. It works on the
 * palette LUT row, so a palette preset that recolors the row changes what the lock snaps to.
 *
 * @example
 * // grd: PaletteLock { palette: dusk }
 */
export class PaletteLock extends PostEffect {
  static {
    fields(this, { palette: { type: "enum", options: PALETTE_LOCK_OPTIONS } });
  }
  palette = "artboard";
  readonly pass = new PaletteLockPass();

  sync(ctx: PassContext): void {
    const name = this.palette;
    let slot = 0;
    if (name !== "artboard") {
      slot = ctx.assets.paletteSlot(name);
      if (slot < 0) {
        slot = 0;
        ctx.warnOnce(
          `palette:${name}`,
          "fx/unknown-palette",
          `PaletteLock on \`${this.node.id}\` names palette \`${name}\`, which the file does not declare; it locks to the first palette`,
          this.node,
          "PaletteLock",
          "declare the palette or pick `artboard`",
        );
      }
    }
    this.pass.slot = slot;
  }
}

