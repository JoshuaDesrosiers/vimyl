# Requirements: Art-App Sample & Empty Documents

Two changes to the core:
- The first-run sample becomes a drawing-app prototype, the one from the demo video.
- A document may have no screens at all. The user can delete every screen and then add a new one.

## R1 Art-app sample
1. `sampleDoc()` shall return one desktop screen named **Studio** (1280×800, `dev: "desktop"`) at x 40, y 40. Its `data` is `{ PANEL: 0 }`. The theme is `fern`, light, hi-fi.
2. The document shall ship with these user classes in `user.pats`:
   - `atool` = `sz-9 r-lg mid hov:bg-white/10 on:bg-white/10 on:fg-violet-300`
   - `item` = `px-3 py-2 r-lg on:bg-violet-500 on:fg-white`
   - `layer` = `row vmid gap-3 p-2 r-xl bg-white/5 on:bg-violet-500/80`
3. It shall also ship with this user CSS in `user.css`: `.wheel{ background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red) }`.
4. The screen's tree shall be built from this expression. It is one line, wrapped here for reading. Join the parts with single spaces.
```
screen rel bg-zinc-800 >
 (at-170,70 w-[940px] h-[620px] bg-white sh-xl clip click-set-PANEL=0 >
   (path-blob w-[300px] h-[280px] fill-orange-200 stroke-transparent at-560,70)
 + (path-swoosh w-[640px] h-[380px] sw-12 stroke-violet-500 at-150,140 draw)
 + (path-loop w-[420px] h-[170px] sw-8 stroke-sky-400 at-80,380 draw)
 + (path-scribble w-[260px] h-[120px] sw-2 stroke-zinc-800 at-600,400 draw)
 + (path-spark sz-14 fill-amber-300 stroke-transparent at-820,60))
 + (abs pin-t pin-x row btw vmid px-4 py-1.5 bg-zinc-900/90 fg-zinc-300 z-20 >
   (row vmid gap-4 t-sm med > "Gallery" fg-white + ico-build + ico-auto_fix_high + ico-select_all)
 + (row vmid gap-1 > (atool on*PANEL==1 click-set-PANEL=1 > ico-brush) + (atool > ico-blur_on) + (atool > ico-ink_eraser)
   + (atool on*PANEL==2 click-set-PANEL=2 > ico-layers) + (sz-7 ml-2 r-full bg-violet-500 b-2 b-white click-set-PANEL=3)))
 + (abs pin-l ml-3 mt-[220px] col vmid gap-3 p-1.5 r-2xl bg-zinc-900/90 fg-zinc-400 >
   (w-7 h-36 r-full bg-zinc-700 col end > h-20 r-full bg-zinc-300) + (sz-7 r-lg b b-zinc-600)
 + (w-7 h-28 r-full bg-zinc-700 col end > h-12 r-full bg-zinc-400) + ico-undo + ico-redo)
 + (abs pin-tr mt-14 mr-24 w-[380px] r-2xl bg-zinc-900 fg-zinc-200 sh-xl row clip in-pop z-30 hidden*PANEL!=1 >
   (col w-32 p-2 gap-1 bg-black/30 t-xs > (item on > "Sketching") + (item > "Inking") + (item > "Painting") + (item > "Airbrush"))
 + (col grow p-2 gap-1 t-xs > (col gap-1 p-2 r-lg bg-white/10 > "6B Pencil" + (path-scribble h-6 w-full sw-2))
   + (col gap-1 p-2 r-lg > "Studio Pen" + (path-wave h-6 w-full sw-4)) + (col gap-1 p-2 r-lg > "Soft Brush" + (path-swoosh h-6 w-full sw-7 fg-zinc-500))))
 + (abs pin-tr mt-14 mr-10 w-64 p-3 r-2xl bg-zinc-900 fg-zinc-200 sh-xl col gap-2 in-pop z-30 hidden*PANEL!=2 >
   (row btw vmid px-1 > "Layers" semi + ico-add) + (layer on > (sz-10 r-md bg-white) + "Line art" grow t-sm + ico-check_box)
 + (layer > (sz-10 r-md bg-orange-200) + "Color" grow t-sm + ico-check_box) + (layer > (sz-10 r-md bg-zinc-100) + "Paper" grow t-sm + ico-check_box))
 + (abs pin-tr mt-14 mr-4 w-72 p-4 r-2xl bg-zinc-900 fg-zinc-200 sh-xl col gap-4 in-pop z-30 hidden*PANEL!=3 >
   (row btw vmid > "Color" semi + "Disc" t-xs fg-zinc-500) + (wheel sz-52 r-full self-c sh-lg b-4 b-zinc-900)
 + (row btw > (sz-8 r-full bg-violet-500 b-2 b-white) + (sz-8 r-full bg-orange-400) + (sz-8 r-full bg-sky-400) + (sz-8 r-full bg-amber-300) + (sz-8 r-full bg-zinc-800 b b-zinc-600)))
```
5. Every class in the sample shall be valid under the sample's own environment. This includes the user pats and the `wheel` CSS class.
6. The old plant-shop sample shall stay available as `fernwayDoc()`, still exported, for tests and for `:e! fernway`. Existing tests that relied on the old sample shall use `fernwayDoc()`.
7. `:e!` shall reload `sampleDoc()`, the art app, including its user classes and CSS. `:e! fernway` shall load the plant shop.

## R2 Documents with no screens
1. `dropScreen`, `:drop`, and `dd` / Delete on a screen root shall delete the last screen too. The document then has `screens: []`, and `sel` is null.
2. Every core function shall work with no screens and never throw:
   - `find`, `walk`, `screenOf`, `targets`, `nav`, `normalKey`, `runPipeline`, `commitBar` and `previewBar`;
   - `renderScreen` callers, `env`, `serialize` and `deserialize`;
   - `startRun`, which shall not be called, so the commands guard first.

   Commands that need an element or a screen shall log an error. They are:
   - `:run`, which logs `add a screen first: :new phone`;
   - `:go`, `:size` and `:name`;
   - the bar's edit, child, sib and before modes.
3. `:new <kind>` on an empty document shall add the screen at 40,40 and select its root.
4. Undo after deleting the last screen shall bring it back.
5. `deserialize` shall accept a save with `screens: []`.

## R3 Settings panel (added 2026-11-20)
1. The sample's `data` shall be `{ PANEL: 0, GRID: false, PRESSURE: true }`.
2. The top bar's left group shall gain a settings tool after `"Gallery"`: `(atool on*PANEL==4 click-set-PANEL=4 > ico-tune)`.
3. The paper shall gain a grid overlay as its first child: `(abs inset dots op-60 show*GRID)`.
4. The screen root shall gain one more child, after the color panel:
```
(abs pin-tl mt-14 ml-4 w-72 p-4 r-2xl bg-zinc-900 fg-zinc-200 sh-xl col gap-4 in-pop z-30 hidden*PANEL!=4 >
   (row btw vmid > "Settings" semi + "Canvas" t-xs fg-zinc-500)
 + (row btw vmid > (col > "Grid overlay" t-sm + "Dots over the paper" t-xs fg-zinc-500)
     + (row vmid w-10 h-6 px-0.5 r-full bg-zinc-700 bg-violet-500*GRID click-toggle-GRID > sz-5 r-full bg-white ml-auto*GRID))
 + (row btw vmid > (col > "Pressure" t-sm + "Stroke width follows the pen" t-xs fg-zinc-500)
     + (row vmid w-10 h-6 px-0.5 r-full bg-zinc-700 bg-violet-500*PRESSURE click-toggle-PRESSURE > sz-5 r-full bg-white ml-auto*PRESSURE))
 + (col gap-2 > (row btw > "Streamline" t-sm + "62%" t-xs fg-zinc-500) + (h-1.5 r-full bg-zinc-700 > h-1.5 w-[62%] r-full bg-violet-400))
 + (row btw vmid > "Canvas size" t-sm + "2732 × 2048 px" t-xs fg-zinc-500)
 + (row gap-2 p-1 r-xl bg-black/30 > (item on grow t-c t-sm > "Light UI") + (item grow t-c t-sm > "Dark UI")))
```
5. Every new class shall be valid under the sample environment. While `PANEL` is 0, the renderer shall hide all four panels.
6. The grid overlay shall be clearly visible on white paper:
   - The sample's `user.css` gains a second rule: `.dotgrid{ background-image:radial-gradient(#a1a1aa 1.5px,transparent 1.8px); background-size:24px 24px }`.
   - The paper's first child becomes `(abs inset dotgrid show*GRID)`.
