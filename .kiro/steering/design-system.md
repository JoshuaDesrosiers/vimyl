---
inclusion: fileMatch
fileMatchPattern: ["apps/**", "design/**", "**/*.css"]
---

# Griddle Design System: 1-bit IDE with dark accents

> **Owner update 2026-11-17: modern light theme.** The editor chrome is now a modern light UI: white and off-white surfaces,
> soft gray lines (`--line`), accent-tint selection (`--sel`/`--sel-fg`), soft shadows (`--shadow`), small radii, a system sans
> stack (`--font-ui`, `--font-px`) and `--font-mono` for code, and stroked 24x24 line icons (`LINE_ICONS` in `theme/icons.ts`,
> drawn by `PixelIcon`). Pixel art stays where it belongs: the stage, sprites, bitmap fonts in artboards. Older 1-bit rules
> below apply to canvas content only.


Visual reference: `design/mockup.html` (interactive). Views: `#paint`, `#camera`, `#prefab`, `#animate`, `#machine`, `#script`, `#grd`.
When building `apps/editor`, match the mockup's layout, tokens and behavior. When the mockup and this doc disagree, this doc wins. Update both together.

## Concept
**A 1-bit structure with a dark-IDE accent layer.** Lines, borders, icons, selection and the canvas chrome are strictly black and white. A small set of dark-IDE accent colors is allowed **only for text and tab fills**: active tabs, section titles, types, categories and syntax. The user's art stays the most colorful thing on screen.

## Tokens
| Token | Value | Use |
|---|---|---|
| `--bk` | `#000` | backgrounds |
| `--wh` | `#fff` | lines, text, icons, selection (inverted rows), primary button |
| `--tab` | `#161a26` | active file, space, dock and code tab fill |
| `--tab-hi` | `#1f2433` | active mode segment |
| `--status` | `#0b0d14` | status bar fill |
| `--acc` | `#7dcfff` | active tab text + underline, panel titles, references in code, camera category |
| `--acc-purple` | `#c099ff` | code keywords, post-processing category |
| `--acc-green` | `#a6e3a1` | strings, `text` type, script category, playing pip |
| `--acc-orange` | `#ffb46b` | numbers, `number`/`int` types, physics category |
| `--acc-pink` | `#ff7ab2` | `trigger` type, effects category |
| `--acc-yellow` | `#f9e2af` | decorators (`@field`), behaviour category |
| `--acc-blue` | `#8aadf4` | `bool` type |
| `--muted` | `#7f849c` | comments, line numbers, idle pip |
| `--diag` | 1px diagonal parallel lines (`/`), 8px apart, white at 40% alpha, SVG pattern | **stage (under-canvas) background** |
| `--d12/--d25/--d50` | dither SVG patterns | out-of-range timeline frames, transparent swatches (not the stage) |

- Every accent passes ≥ 4.5:1 on `#000`. Re-check any new accent before adding it.
- Accents never color borders, icons, the selection highlight or the artboard frame.
- Color is never the only signal. Categories carry text labels, field types carry glyphs (`#` number, `?` bool, `~` enum, `*` color, `@` reference, `$` data), and states carry names.

## Type
- **VT323** for body, values, code and inputs, at 19px.
- **Silkscreen** for section headers, tabs, buttons and badges: 10–11px, uppercase, letter-spacing .06em.
- Text inside artboards uses bitmap fonts only.

## Geometry
- 1px solid white lines. Dashed seams inside panels.
- No border-radius, no blur, no gradients.
- Hard white offset shadows: 2px on buttons, 3px on floating panels and state nodes, 6px behind the artboard.
- **Selected list rows are inverted** (white background, black text). Active **tabs** use the `--tab` fill with an `--acc` underline.
- Hover is a 1px dashed inset outline. Focus is a 1px dashed outline with a 2px offset. Never remove focus.

## Toolbar & title bar fidelity
- **Tool icons are pixel-art icons**, never letters. Use the 9×9 one-bit grids from `ICONS` in `design/mockup.html` (select, board, pencil, eraser, bucket, rect, text, nine, bone, camera, bind, script, play) and draw new ones in the same style for tools the mockup lacks (picker, line, marquee/select-pixels, mirror X, mirror Y, frame). Render them crisp (canvas or SVG with `shape-rendering: crispEdges`, integer scale 2), white on black, inverted when pressed, with the shortcut in the tooltip and an `aria-label`.
- **Title bar:** every item (logo, File menu button, file tabs, saved state) is vertically centered in the 34px bar with consistent 14px horizontal padding; the File button is a proper title-bar button aligned with the tabs, not floating at the top edge.
- Compare against `design/mockup.html` screenshots; layout, spacing and iconography should match closely.

## Document tabs (owner decision)
There is **no Code mode**. One tab strip above the center area holds open artboards, script files and the `.grd` source view. Double-click a script (Scripts list, inspector link) or an artboard to open it as a tab; an artboard tab shows the stage, a code tab shows the code editor in the same place.

## Sliders (owner decision: never native)
No native `<input type="range">` anywhere. Use one custom **tick-ruler slider** component:
- A horizontal row of short vertical ticks (1px wide, 6px tall, evenly spaced every 3–4px across the track), like a ruler.
- **Color indication:** ticks from the minimum up to the current value are drawn in the field's accent color (by type: number/int `--acc-orange`, the trail/hp-like values may use their bound color; default `--acc`); ticks after the value are white at 35%.
- **Thumb:** the tick at the current value is taller (14px) and full white with a 1px black gap on each side, so it reads in 1-bit too; the numeric value sits to the right in VT323.
- Interaction: click/drag anywhere on the track sets the value (snapping to `step`); wheel over a focused slider nudges; keyboard: ←/→ step, Shift+←/→ 10 steps, PageUp/PageDown 10%, Home/End min/max.
- Accessibility: `role="slider"`, `aria-valuemin/max/now`, `aria-valuetext` with units, `aria-label` from the field name; visible 1px dashed focus outline; color is never the only signal (the tall thumb tick marks the value).
- Under `prefers-reduced-motion`, no animated transitions between values.

## Layout
```
title bar 34px   [logo][file tabs ................................................ saved]
toolbar 44px     [select artboard | pencil eraser fill | shape text nine bone camera | bind scripts play] .. [export] [DESIGN|ANIMATE]
main             [left 264px | center | inspector 320px]
status 26px      [pip run state · cursor · tool hint .............. frame ms · physics · native res]
```
- No profile, avatar, invite or agent UI anywhere.
- **Left:** Hierarchy (ARIA tree; icons + a component count + a bound bolt) → Data (view models; type names colored) → Scripts (component files, "used Nx") → Animations → Assets (prefabs first, palette, sprites, fonts).
- **Center:** space bar (zoom, fit, toggles for grid (**off by default**), colliders and post-fx) → stage (diagonal-line background `--diag`; artboard label; contextual palette and source editor when painting; floating Hit/Play) → dock in Animate mode (Timeline, State machine) → code view in Code mode (tabs: `hud.grd` live plus each script).
- **Inspector:**
  - With nothing selected: Artboard, Palette preset, Physics world, Runtime stats.
  - With a node or prefab: header → Transform / type sections → Data binding → **Components**.
  - Each component is a collapsible section with an enable checkbox, its name, a colored category tag and a remove button. Its fields are generated from `@field` metadata.
  - At the end, **+ Add component** opens a categorized menu (Physics, Effects, Behaviour, Camera, Post-processing, Scripts, New script component).

## Code view
Syntax colors: keywords purple, strings green, numbers orange, `@field` yellow, references/components cyan, comments muted italic, line numbers muted. Highlighting is **single-pass tokenization**; never chain regex replacements over HTML.

## Canvas rules
See `pixel-rendering.md`. Selection is marching ants (static under reduced motion). The collider overlay draws solid outlines for bodies and dashed ones for sensors.

## Motion & accessibility
- Frame-stepped motion only. No easing on pixel content or chrome.
- `prefers-reduced-motion`: no marching ants, no blinking pip, no camera shake or flash strobing in preview.
- Never flash content more than 3 times per second.
- State changes are announced in a polite live region.
- The hierarchy is a `tree`, tab strips are `tablist`s, and the add-component popup is a `menu`. Every control has an accessible name.
