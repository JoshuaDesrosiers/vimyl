# The class language

Griddle's language is classes: short words that you put on elements, plus a tree expression that builds many elements at once.

A class is one word such as `col`, `gap-4`, `bg-card` or `click-back`. An element is a list of classes. Small classes do one thing (`p-4`). Big ones stand for a bundle (`btn`, `mobdock`, `@pricing`). A class the language does not know is kept and marked as unknown. It is never thrown away, so you can fix a typo without retyping.

## Tree expressions

A tree expression is a line of classes joined by operators. Type it in the child, sibling or edit bar.

| Operator | What it does |
| --- | --- |
| `a > b` | `b` is a child of `a` |
| `a + b` | `b` is a sibling of `a` |
| `^` | Climb one level, so the next item is a sibling of the parent |
| `( … )` | Group several items |
| `( … )*3` | Repeat the group 3 times. The count is clamped to 1 to 40 |
| `tok*3` | Repeat one item 3 times |
| `"text"` | Text content. `{KEY}` is replaced by a data value |
| `@kit` | Drop in a whole component. See [kits](./05-kits.md) |

Here is a small gallery screen. The sketch cards repeat four times:

```griddle
screen > @navbar + (col gap-5 px-5 > "Your sketches" t-sm + (g2 gap-3 > (cardy p-2.5 gap-2 > img-1:1 r-xl + (col px-1 > "Sketch 1" semi t-sm + "Edited today" t-xs fg-mute))*4)) ^ @dock
```

Extra classes on a kit item go onto the kit's root, as in `@card w-1/2`. A build stops at 400 elements and a nesting depth of 10.

A condition suffix such as `bg-pri*CART>0` or `hidden*!MENU` stays one item. A vertical bar is not part of a tree expression. It separates [commands](./10-commands.md).

## Class categories

Every class belongs to one category. The editor colors a class chip by its category, and the Classes panel groups by it.

| Category | What it covers | Examples |
| --- | --- | --- |
| Layout | Direction, alignment, grids, position, overflow, rotation, stacking, anything not listed below | `row`, `col`, `mid`, `btw`, `g3`, `abs`, `pin-b`, `at-40,80`, `clip`, `z-10` |
| Space | Padding, margin, gap, width, height, corner radius | `p-4`, `px-5`, `mt-auto`, `gap-3`, `w-full`, `h-40`, `sz-10`, `r-xl` |
| Type | Font, size, weight, spacing, alignment | `t-xl`, `semi`, `f-disp`, `trk-tight`, `lh-tight`, `t-c`, `trunc` |
| Color | Brand and Tailwind colors, borders, shadows, opacity, blur, stroke width | `bg-pri`, `fg-mute`, `bg-sky-500/20`, `b-2`, `sh-xl`, `op-60`, `sw-4` |
| Motion | Entrances, loops, delays, lazy loading | `in-up`, `stg`, `loop-float`, `dl-200`, `lazy` |
| Content | Text, images, icons, paths | `"Hello"`, `lip7`, `img-16:9`, `ico-favorite`, `path-wave` |
| Act | Taps, swipes, events | `click-"Cart"`, `sl-back`, `hover-show-TIP` |
| Data | Conditions and bindings | `show*CART>=1`, `hidden*!MENU`, `type-QUERY` |

Two more kinds sit beside these. A pattern (such as `btn`, `chip`, `cardy`, `mobdock`) is one word that stands for many classes. A kit (`@card`, `@hero`) is a tree of elements. Your own classes and kits are described in [your classes](./08-your-classes.md).

## Sizes and spacing

Spacing and size classes take a number, `px`, `auto`, a fraction or an arbitrary value:

- `p-4` is 16px, because each step is 4px. `p-2.5` is 10px.
- `w-full`, `w-1/2`, `h-fit`.
- `-mt-2` is a negative margin.
- `w-[300px]` and `t-[22px]` take any CSS value in square brackets.
- `f-[Space_Grotesk]` loads a Google Font. An underscore stands for a space.

## Colors

The brand colors follow the theme, so they change with the brand and with light or dark:

```griddle
bg-card fg-mute b-line
```

The roles are `sur`, `card`, `ink`, `mute`, `line`, `pri`, `onpri`, `acc` and `onacc`. The prefixes are `bg-`, `fg-`, `b-`, `bt-` and `bb-`.

Tailwind colors work too. Write a palette, a shade from 50 to 950, and an optional opacity:

```griddle
bg-sky-500 text-slate-600 border-zinc-200 bg-white/10 stroke-violet-400 fill-orange-200
```

The prefixes are `bg`, `fg`, `text`, `b`, `border`, `bt`, `bb`, `outline`, `fill`, `stroke` and `accent`. Add `/NN` for opacity: `bg-pri/10`, `bg-sky-500/20`. In lo-fi, colored palettes show as gray at the same shade, so a sketch stays a sketch.

## Variants

A variant prefix decides when a class applies. A class with a variant that is off right now is still valid. It just does nothing.

| Variant | When it applies |
| --- | --- |
| `hov:` `prs:` `foc:` | While the element is hovered, pressed or focused |
| `on:` | When the element has the `on` class. See `on*TAB==2` in [data](./06-data-and-interactions.md) |
| `dark:` `light:` | In dark or light brand colors |
| `lo:` `hi:` | In lo-fi or hi-fi |
| `mob:` `tab:` `desk:` | On phone, tablet or desktop screens |
| `sm:` `md:` `lg:` `xl:` `2xl:` | When the screen is at least 640, 768, 1024, 1280 or 1536px wide |

```griddle
col g1 md:g2 lg:g3 px-5 lg:px-16 hov:lift prs:shrink dark:bg-card mob:px-5
```

The breakpoints compare against the width of the screen itself, not the browser window. Resize a screen to see them change. See [screens and style](./09-screens-and-style.md).

## Content

- `"text"` is text. Put `{KEY}` in it to show a data value.
- `lip7` is seven lorem words. `lip24` is a paragraph. `lih3` is a lorem headline.
- `img`, `img-16:9` and `img-1:1` are image placeholders. `src-photo` uses an image you uploaded in the Style tab. `src-"https://…"` uses a web image.
- `ico-favorite` is a Material icon. Add `solid` to fill it.
- `path-wave` is a stroke. See [motion](./07-motion.md) for `draw`.

For every class the Classes panel suggests, see the [class reference](./04-reference.md).
