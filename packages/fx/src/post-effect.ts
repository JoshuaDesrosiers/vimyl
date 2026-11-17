/**
 * `PostEffect`: the base of the four post-processing components.
 *
 * A post effect lives on a camera node. Its `pass` is a `@griddle/render` post pass; every frame `sync`
 * copies the component's fields (and what the assets know: the darkest palette color, a palette's LUT row)
 * into it. The camera collects the enabled effects in component order, so disabling one removes only its pass.
 */
import { Component } from "@griddle/core";
import type { PostPass } from "@griddle/render";
import type { PassContext } from "./state";

/**
 * Base class of `Scanlines`, `DitherVignette`, `PaletteLock` and `Outline`. Not a component of its own.
 *
 * @example
 * export class Invert extends PostEffect { readonly pass = new InvertPass(); sync() {} }
 */
export abstract class PostEffect extends Component {
  static category = "Post-processing";
  /** The pass handed to the backend. The same object every frame. */
  abstract readonly pass: PostPass;
  /** Copies this component's field values into `pass`. Called once per frame while the effect is enabled. */
  abstract sync(ctx: PassContext): void;
}

