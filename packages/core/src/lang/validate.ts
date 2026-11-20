import type { Category, Env } from "../types";
import { applyTok, defaultCtx, kitExists, newCompiled } from "./compile";
import { has } from "./num";
import { PAT } from "./tables";

/** Removes leading variant prefixes such as `md:` or `hov:dark:`. */
export const strip = (t: string): string => t.replace(/^((dark|light|lo|hi|mob|tab|desk|hov|prs|foc|on|sm|md|lg|xl|2xl):)+/, "");

/** True when the token means something: it compiles, is `*N`, is a known kit, or is a user class. */
export function valid(tok: string, env: Env): boolean {
  const b = tok.replace(/\*\d+$/, "");
  if (env.user.has(b)) return true;
  if (/^@/.test(b)) return kitExists(b.slice(1), env);
  if (/^\*\d+$/.test(tok)) return true;
  return applyTok(b, newCompiled(), "base", defaultCtx(env));
}

/** The editor category of a token. `userPats` lets `:def` aliases count as patterns. */
export function catOf(t: string, userPats: Readonly<Record<string, readonly string[]>> = {}): Category {
  if (/^at-/.test(t)) return "layout";
  if (/\*!?[A-Za-z_]/.test(t)) return "data";
  if (/^(click-|s[lrud]-|tr-|(focus|hover)(-lost)?-|hold-|dbl-|seen-|after-\d|every-\d|key-[a-z0-9]+-|type-[A-Za-z_])/.test(strip(t))) return "act";
  const b = strip(t).replace(/\*\d+$/, "");
  if (b[0] === '"' || /^(li[ph]\d+|img(-\d+:\d+)?|ico-.+|solid|src-.+|path-.+)$/.test(b)) return "content";
  if (/^sw-|^draw$/.test(b)) return "color";
  if (b[0] === "@") return "kit";
  if (has(PAT, b) || has(userPats, b)) return "pat";
  if (/^(in-|loop-|dl-|dur-|lazy-)|^(stg|lazy|lift|shrink|pop|dim|on)$/.test(b)) return "motion";
  if (/^(bg|fg|b|bt|bb|text|border|outline|fill|accent)-|^op-|^(sh|blur)/.test(b) || b === "b") return "color";
  if (/^(t-|lh-|trk-|f-)|^(thin|light|med|semi|bold|black|it|up|nowrap|trunc|clamp\d)$/.test(b)) return "type";
  if (/^-?(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|w|h|sz|minw|minh|maxw|maxh|r|rt|rb)-/.test(b)) return "space";
  return "layout";
}
