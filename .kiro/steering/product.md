---
inclusion: always
---

# Product: Griddle

**Tagline:** Design by typing. Vim, meet design.

Griddle is a keystroke-first UI prototyper. You click an element and type short, witty classes. You add children with a few keys. You get a clickable, data-driven prototype without ever seeing code.

**Reference implementation:** `design/griddle-type.html` is a working single-file mockup. It defines how everything should look and behave. Its script, extracted for reading, is `design/reference/griddle-type.js` (about 1200 long lines). Every table and rule in Griddle comes from there. **Grep it by name** (for example `function util`, `const KITS=`, `case"size"`). Do not read the whole file.

## What a user does
1. Clicks an element, or presses `Tab` to add a child, then types classes such as `col gap-4 p-6 bg-card r-2xl sh`.
2. Uses the tree operators to make many elements in one line: `>` child, `+` sibling, `^` climb, `( … )*3` repeat, `@kit` drops in a whole component, and `"quoted text"` adds text.
3. Switches looks instantly: lo-fi and hi-fi, light and dark, and 12 brand themes.
4. Makes it interactive with data. `click-toggle-MENU` and `hidden*!MENU` give a working menu, and `bg-pri*CART>0` is a conditional class. Then `:run` plays the prototype.
5. Uses Vim-style commands:
   - `:sel chip | add r-md`, `:set CART=3`, `:new tablet`, `:def hero col gap-6 p-8`, `:draw comet`;
   - normal-mode keys: `dd`, `yy`, `p`, `.`, `qa…q`.
6. Makes its own vocabulary:
   - user classes (`:def`) and user kits (`:kit`);
   - raw CSS classes;
   - hand-drawn stroke paths that become `path-name` classes.

## Pillars
1. **Classes are the whole language.** There are small utilities (Tailwind-shaped: `p-4`, `w-full`, `bg-sky-500/40`) and big bundles (`btn`, `mobdock`, `@pricing`). Unknown classes are kept and flagged, never thrown away.
2. **Fast children.** A tree expression builds a whole screen in one line.
3. **Data drives the UI.** Conditions, click actions, swipes and transitions all read from and write to one flat `data` map.
4. **Screens:** phone, tablet, desktop and canvas. They are free-placed and resizable. Resizing a screen sets its device type. `sm: md: lg: xl: 2xl:` respond to the screen width.
5. **Your own words.** User classes, kits, raw CSS and paths are saved alongside the document.

## Kiroween
- Category: **Frankenstein**. Griddle stitches together a Tailwind-style utility language, Vim's modal editing, Emmet-style tree expressions and a data-driven prototype runner.
- Kiro builds Griddle from the specs in `.kiro/specs`, in the order given in `roadmap.md`.
