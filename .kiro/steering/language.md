---
inclusion: always
---

# The Griddle Class Language (quick reference)

The oracle is `design/reference/griddle-type.js`. Function names below are its names, so grep them.

## Tree expressions (`lex`, `ast`, `inst`, `build`)
```
screen > @navbar + (col gap-5 px-5 > "Hello {NAME}" t-sm + (card > img-1:1 + "Fern" semi)*4) ^ @dock
```

**Operators:**
- `a > b`: b is a child of a.
- `a + b`: b is a sibling of a.
- `^`: climb one level.
- `( … )`: group. `( … )*N` repeats the group N times, clamped to 1–40.
- `tok*N`: repeats an item.
- `"text"`: text content.
- `@kit`: expands a kit expression. Extra tokens on the same item go onto the kit's root.

**Lexing:** the `LEXRX` regex.
- A data suffix such as `bg-pri*CART>0` or `hidden*!MENU` stays one token.
- `|` separates commands, not tree items.

**Limits:**
- 400 nodes per build (`BUDGET`).
- Nesting depth 10.
- Kits are cached as AST (`KAST`).

## Node
```ts
{ id: string, t: string[], k: Node[], css?: string }
```
`t` is the list of classes. `k` is the children. `css` is per-element raw CSS.

## Token families (`applyTok`, `util`)
- **Content:**
  - `"text"`: text; `{KEY}` is replaced from data.
  - `lip7`: 7 lorem words. `lih4`: a lorem heading, which also applies `f-disp t-2xl bold lh-tight trk-tight`.
  - `img` or `img-16:9`.
  - `ico-name`: Material Symbols icon.
  - `src-url`: image source.
  - `path-name` or `path-"M…"`: stroke shape.
  - `solid`: filled icon.
- **Spacing and size:**
  - `p px py pt pr pb pl m mx my mt mr mb ml gap`, with `-N` = N×4px, `-px`, `-auto` or `-[12px]`. Negative margins: `-mt-2`.
  - `w h sz minw minh maxw maxh`, with `-N`, `-full`, `-fit`, `-1/2` or `-[300px]`.
- **Shape:**
  - Radius: `r rt rb rl rr`, with `-sm…3xl`, `-full`, `-btn`, `-card` or `-field`. Bare `r` uses the style roundness.
  - Shadow: `sh sh-sm sh-lg sh-xl sh-0`. Lo-fi turns shadows into a 1.5px line ring.
  - Other: `op-N`, `z-N`, `rot-N`, `blur-N`, `ratio-W:H`.
  - Borders: `b-N`, `b bt bb bl br dash`.
- **Type:**
  - Size: `t-2xs…6xl`, `t-[22px]`.
  - Line height and tracking: `lh-*`, `trk-*`.
  - Font: `f-disp f-body f-btn f-mono f-serif`, `f-[Caveat]` (Google Font).
  - Weight: `thin light med semi bold black`.
  - Style: `it up nowrap trunc clamp3`.
  - Align: `t-c t-r t-l`.
- **Layout (`FIX`):**
  - Flow: `row col wrap mid vmid btw aro end grow`, `g1…g6` (grid columns), `self-s/c/e`.
  - Position: `abs rel stick inset pin-t/b/l/r/x/y/tl/tr/bl/br`, `at-X,Y` (absolute position).
  - Overflow and visibility: `clip scroll-x scroll-y hide hidden`.
  - Effects: `lift shrink pop dim dots bg-grad blur-bg nosh`.
- **Role colors (theme):**
  - `bg- fg- b- bt- bb-` + `sur card ink mute line pri onpri acc onacc`, with an optional `/NN` alpha.
  - Output: `var(--c-role)` or `color-mix(...)`.
- **Tailwind colors (`TWC`, `TWRX`, `twColor`):**
  - Prefixes: `bg fg text b border bt bb outline fill stroke accent`.
  - Value: palette-shade (`sky-500`), or `black white transparent current`. Optional `/NN` alpha.
  - In lo-fi, chromatic palettes map to `neutral` at the same shade.
  - `fill-*` sets `--pf` and `stroke-*` sets `--ps`.
- **Paths:**
  - `sw-N`: stroke width, sets `--sw`.
  - `draw`: animate the stroke on.
- **Motion:**
  - Entrances: `in-fade/up/down/left/right/pop/blur`.
  - Loops: `loop-pulse/float/spin/wiggle/bounce`.
  - `stg`: staggers the children.
  - `lazy` / `lazy-<ms>`: the element arrives late behind a shimmer skeleton. Lazy elements in a screen are staggered.
  - Events, which use the `click-` action grammar: `focus-A`, `focus-lost-A`, `hover-A`, `hover-lost-A`, `hold-A`, `dbl-A`, `seen-A`, `after-<ms>-A`, `every-<ms>-A`, `key-<k>-A`. `type-KEY` binds editable text to data.
  - Events, which use the `click-` action grammar: `focus-A`, `focus-lost-A`, `hover-A`, `hover-lost-A`, `hold-A`, `dbl-A`, `seen-A`, `after-<ms>-A`, `every-<ms>-A`, `key-<k>-A`. `type-KEY` binds editable text to data.
  - Timing: `dl-N` (delay), `dur-N` (duration).
- **Patterns (`PAT`):** one word stands for many classes. Examples: `btn ghost chip pill cardy glass mobdock topbar sheet scrim toast fab field ava iconbtn hero board note frame bubble me`.
- **Kits (`KITS`):** 38 tree expressions, used as `@navbar` … `@cards`.

## Variants (`VARIANTS`)
`dark: light: lo: hi: mob: tab: desk: sm: md: lg: xl: 2xl:` decide whether a class applies.
- `BP` = {sm 640, md 768, lg 1024, xl 1280, 2xl 1536}. Each is compared with the screen width `w`.
- When a variant is off, the class is still *valid*. It just applies nothing.

`hov: prs: foc: on:` are states. They write into separate declaration buckets. `on` also marks the element as on.

## Data
- **Condition suffix (`evalCond`):** `cls*KEY`, `cls*!KEY`, `cls*KEY==v`, with `!= >= <= > <`.
  - `show*X` shows the element only when X holds.
  - `hidden*X` hides it when X holds.
  - Any other class applies only when the condition holds.
- **Values (`parseVal`):** `true`, `false`, numbers, otherwise strings. Truthiness follows `truthy`.
- **Click actions:**
  - `click-toggle-K`, `click-set-K=v`, `click-inc-K`, `click-dec-K`, `click-show-K`, `click-hide-K`.
  - `click-ScreenName`, `click-back`, `click-play`, `click-delay-N`.
- **Swipes and transitions:**
  - `sl- sr- su- sd-` + a screen name or `back`.
  - `sl-N`: swipe sensitivity.
  - `tr-fade/up/down/push/back/none`: screen transition.

## Screens
- **Devices (`DEVS`):** phone 390×844, tablet 820×1180, desktop 1280×800, canvas 1440×900.
- `devFor(w)`: mobile if w < 600, tablet if w < 1024, otherwise desktop. Canvas screens keep the canvas type.

## Categories (`catOf`)
Every class falls into one category: layout, space, type, color, motion, content, act, data, kit, pat. The editor groups classes by category.
