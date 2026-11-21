# Screens and style

Screens hold your design, and the Style tab sets how every screen looks.

## Screens

A document has any number of screens, placed freely on the canvas. Each has a device type that decides its size and which `mob:` `tab:` `desk:` and `sm:` to `2xl:` variants apply.

| Command | What it does |
| --- | --- |
| `:new phone` | New phone screen, 390 by 844 (`mobile` works too) |
| `:new tablet` | New tablet screen, 820 by 1180 |
| `:new desktop` | New desktop screen, 1280 by 800, with an address bar |
| `:new canvas` | New design canvas, 1440 by 900, for boards and flows |
| `:new phone Checkout` | New phone screen with a name |
| `:name Home` | Rename the selected screen. With no name it tells you the current one |
| `:url myapp.com/home` | Set the address bar text of a desktop screen. With no text it clears it |
| `:size 390x844` | Resize to an exact size |
| `:size tablet` | Resize to a device's size |
| `:size h+400` | Make it 400px taller. `w-100` and `w500` work too |
| `:go Cart` | Select a screen and center it |
| `:drop` | Delete the selected screen. `:drop Cart` deletes another one |

You can also press `dd` on a screen's root element to delete the screen, or use the delete button above it. Press `u` to bring it back.

Delete the last screen and the document is empty. The canvas then shows how to start: type `:new phone`, or press the `+` button at the top. Every other command that needs a screen tells you to add one first.

Without an address, a desktop screen shows `yoursite.com` followed by the screen's name as a path. The screen named Home shows just `yoursite.com`. Double-click the address bar to edit it.

### Moving and resizing

- Drag a screen by its name above it to move it. Double-click the name to rename it.
- Drag the right edge, bottom edge or corner of a screen to resize it. Double-click the corner to go back to the device size.
- Resizing sets the device type from the new width: phone under 600px, tablet under 1024px, desktop above that. A canvas stays a canvas.
- Inside a `board` or a canvas screen, `at-40,80` places an element at x 40 and y 80. Drag an element that has `at-` to move it. It snaps to 4px, or to 1px while `Alt` is held.

```griddle
screen rel bg-zinc-800 > (at-170,70 w-[940px] h-[620px] bg-white sh-xl clip > (path-blob w-[300px] h-[280px] fill-orange-200 stroke-transparent at-560,70))
```

## Layers

The Layers panel lists screens and elements as a tree. Click a row to select it. Drag a row to move that element:

- Drop on the top quarter of a row to place it before that element.
- Drop on the bottom quarter to place it after.
- Drop on the middle to place it inside, as the last child.
- A screen row only takes elements inside it.

`Esc` cancels a drag. `Alt-j` and `Alt-k` move the selected element among its siblings from the keyboard.

## Lo-fi and hi-fi

Lo-fi shows a sketch: gray shapes, outlined shadows, and boxes for images and icons. Hi-fi shows the real brand. Press `\` or run `:lo` and `:hi` to switch. In lo-fi, colored Tailwind palettes show as gray, so the layout is what you judge.

`lo:` and `hi:` variants apply to one mode only: `lo:hide` hides an element in lo-fi, and `hi:sh-lg` adds a shadow in hi-fi.

## Light and dark

`:dark` and `:light` switch the brand colors. The `dark:` variant applies only in dark, as in `dark:bg-card`. Picking a dark theme such as `neon`, `dusk` or `midnight` switches to dark for you.

`:state hov`, `:state prs` and `:state on` preview what `hov:`, `prs:` and `on:` classes look like, without hovering. `:state idle` goes back.

## The Style tab

The Style tab sets the look of the whole document.

| Section | What it sets |
| --- | --- |
| Brand | Pick a theme, or edit a copy of one. Same as `:theme name` |
| Colors | The brand roles, separately for light and dark. You can add your own role |
| Fonts | Fonts for headings (`f-disp`), paragraphs (`f-body`) and buttons (`f-btn`). Any Google Font |
| Corners | Roundness, button shape (square, rounded or pill), card radius and field radius. They drive `r`, `r-btn`, `r-card` and `r-field` |
| Images | Upload images, then use one with `src-name`. Web images work with `src-"https://…"` |
| Paths | Strokes you can type as `path-name`, built in and your own |
| Tailwind colors | Click a shade to put it on the selection |

The themes are `fern`, `ember`, `tide`, `grape`, `plain`, `midnight`, `mono`, `paper`, `neon`, `ocean`, `rose` and `dusk`.

### Paths and drawing

Built-in paths are `wave`, `loop`, `zigzag`, `swoosh`, `scribble`, `arrow`, `underline`, `circle`, `star`, `heart`, `blob` and `spark`. Use one as a class:

```griddle
path-heart sz-14 sw-4 stroke-rose-500 fill-rose-200 loop-pulse
```

Draw your own with `gd`, with `:draw squiggle`, or with the Draw a path button. Drag across any screen to make the stroke, and it becomes `path-squiggle`. `Esc` cancels. Or type the path data yourself:

```
:path wave2 M0 50 C 30 0, 70 100, 100 50
```

`:unpath wave2` removes it. A path draws itself on with `draw`, as in [motion](./07-motion.md). You can also write the data straight into a class: `path-"M0 50 L100 50"`.
