# Requirements: Class Language

The heart of Griddle. It covers turning a typed line into a node tree, and turning a node's classes into CSS declarations plus content, motion and interaction metadata. Everything lives in `packages/core/src/lang`, plus `packages/core/src/data/cond.ts`.

Reference: `design/reference/griddle-type.js`. See `language.md` for the token families.

## R1 Package scaffold
1. The system shall provide `packages/core` as `@griddle/core`:
   - `type: module`, `main` and `types` pointing at `./src/index.ts`, `sideEffects: false`;
   - a `tsconfig.json` that extends `../../tsconfig.base.json` with `lib: ["ES2022"]` (no DOM).
2. `pnpm install`, `pnpm typecheck` and `pnpm vitest run packages/core` shall succeed from the repo root.

## R2 Lexing
1. WHEN given a source string, `lex` shall split it into tokens exactly as the reference `LEXRX` does. Specifically:
   - a quoted string stays one token, even when it contains spaces;
   - `)*N` is one token;
   - `> + ^ ( )` are each their own token;
   - a token with a data suffix (`bg-pri*CART>0`, `hidden*!MENU`, `x*K==a`) stays one token.
2. An unterminated quote shall run to the end of the input without throwing.

## R3 Tree expressions
1. WHEN tokens are parsed, the parser shall:
   - attach the item after `>` as a child of the previous item;
   - add `+` items as siblings;
   - climb one level on `^`, but never above the top level;
   - treat `( … )` as a group.
2. WHEN an item or group carries `*N`, the system shall repeat it N times, with N clamped to 1–40.
3. WHEN an item contains `@name` and `name` is a kit, the system shall expand the kit's expression in its place.
   - The item's other tokens are appended to the first expanded node.
   - Kit ASTs are cached.
   - User kits (R8.3) are resolved the same way.
4. The system shall stop creating nodes after 400 nodes per `build` call and after nesting depth 10. It shall not throw.
5. Each built node shall be `{ id, t, k }`, with ids taken from an injected id source.

## R4 Compile
1. WHEN `compile(node, ctx)` runs, it shall return a `Compiled` record. The record contains:
   - declaration maps `base`, `hov`, `prs`, `foc`, `on`;
   - `content`: text, lorem, img, ico or path;
   - `anim`, `loop`, `stg`, `isOn`, `solid`, `grab`, `src`, `pdraw`, `delay`;
   - `click[]`, `swipe{}`, `sens{}`, `tr`;
   - `userClasses[]` and `unknown[]`.
2. The system shall support every token family in `language.md` with the reference's output values. Covered:
   - `util`, `FIX`, `PAT`, spacing, sizing, radius, shadow, type and role colors;
   - Tailwind colors, paths, `sw-`, `draw`, `at-X,Y`;
   - motion, content, actions, swipes and transitions.
3. WHEN a token has a variant prefix whose condition is off for `ctx`, the system shall apply nothing but count the token as valid. The conditions:
   - `dark` / `light`; `lo` / `hi`;
   - `mob` / `tab` / `desk` (device);
   - `sm…2xl` (width below the breakpoint).
4. WHEN a token has a state prefix (`hov: prs: foc: on:`), the system shall write its declarations into that state's map.
5. WHEN a token has a data condition suffix, the system shall evaluate it against `ctx.data`. Rules:
   - `show*` and `hidden*` / `hide*` set `display: none` according to the condition;
   - for any other token, the base class applies only when the condition holds;
   - the token is valid whether or not the condition holds.
6. Tokens that are user class names shall go into `userClasses`. Tokens that mean nothing shall go into `unknown`. Neither shall throw.
7. Recursion through patterns and variants shall stop at depth 6.

## R5 Colors and themes
1. Tailwind tokens shall resolve through `TWC` with the full 22 palettes × 11 shades, plus `black white transparent current`. A `/NN` alpha is appended as hex.
2. WHEN `ctx.lofi` is true, chromatic Tailwind palettes shall map to `neutral` at the same shade, and shadows shall become the lo-fi ring.
3. The system shall export the frozen tables `THEMES` (12 themes, each with light and dark role palettes and fonts) and `LOFI`, copied from the reference.

## R6 Conditions
1. `parseVal` shall turn `true` and `false` into booleans and numeric strings into numbers. Anything else becomes a string with its quotes removed.
2. `truthy` and `evalCond` shall match the reference for every operator: none, `!`, `== != >= <= > <`.
3. `interp(text, data)` shall replace `{KEY}` with the data value. An unknown key is left as `{KEY}`.

## R7 Validation and categories
1. `valid(tok, env)` shall return true when:
   - the token compiles to something under a default context; or
   - it is `*N`; or
   - it is a known kit `@name`; or
   - it is a user class.
2. `strip(tok)` shall remove leading variant prefixes. `catOf(tok)` shall return one of: layout, space, type, color, motion, content, act, data, kit, pat. The rules are the reference's.
3. The system shall export `VOCAB`, the grouped suggestion list with descriptions, copied from the reference.

## R8 Environment
1. Paths shall be resolved through `ctx.paths`, a map of user paths that override the built-in `PATHS`. An inline `path-"M…"` shall also be accepted.
2. Style roundness `ctx.style.round` shall scale bare `r`, as in the reference `radv`.
3. A `kits` map in the environment shall add user kits on top of `KITS`.

## R9 Lorem
1. `lorem(seed, n, heading)` shall be deterministic and match the reference `lorem` and `hash`.
