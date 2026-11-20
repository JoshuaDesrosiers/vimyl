# Requirements: Document & Commands

This spec covers the editable document, the tree and screen operations, undo, the `:` command language and the Vim-style normal-mode key machine. It also covers the user's own vocabulary (user classes, kits, raw CSS, paths) and saving and loading.

Everything is pure. The pattern is `(EditorState, input) => { state, log, effects }`. Effects are instructions the studio carries out, such as fitting the view or opening the bar. The studio does the side effects.

Reference: `design/reference/griddle-type.js`. Grep for `runCmd`, `normalKey`, `nav`, `dupN`, `delN`, `yank`, `paste`, `dropLast`, `repeat`, `applyDiff`, `matchSel`, `commit`, `barInput`, `topSplit`, `defUser`, `undefUser`, `scopeCSS`, `serNode`, `rdp`, `smoothD`, `placeScreens`, `normScreens`, `devFor`, `SAVEKEY` and `sampleScreens`.

## R1 Document model
1. A document shall hold:
   - `screens`: each `{ id, name, dev, w, h, x, y, root }`;
   - `data`, `theme`, `dark`, `lofi`, `style.round`;
   - `user`: `{ pats, kits, css }`;
   - `paths`;
   - `uid`.
2. An editor state shall hold:
   - `doc`;
   - `sel`, `multi[]`;
   - `state` (idle, hov, prs or on);
   - `undo[]` and `redo[]`, at most 80 entries;
   - `yank`, `last`, the repeatable change;
   - `vim`: `{ count, pending, rec, macros, lastReg }`.
3. `sampleDoc()` shall return the reference sample: its screens, with data `NAME CART TAB SAVED SHEET TOAST HIDEDOCK`.
4. `find(doc, id)` shall return `{ node, parent, index, screen, depth }` or null. `walk` shall visit nodes in document order.

## R2 Tree operations
1. The system shall support these operations, each matching the reference:
   - insert inside, insert after, insert before;
   - wrap the selection in a new box (`col gap-3` when no classes are given);
   - duplicate N times;
   - delete N;
   - yank N; paste after, or paste inside;
   - drop the last class N times;
   - move up or down (Alt-j/k, `J`/`K`);
   - navigate with `h j k l`. Up and down at the root move between screens.
2. **Pasting and duplicating:** both shall re-id every copied node.
3. **Deleting a root:** WHEN the selection is a screen root and delete is requested, the system shall delete that screen. It shall refuse to delete the last screen.
4. **Undo:** every change shall push undo and clear redo. `u`, `Ctrl+Z` and `Ctrl+Shift+Z` / `Ctrl+R` shall undo and redo.

## R3 The bar (edit, child, sibling, before)
1. `commitBar(state, mode, text)` shall apply a typed line.
   - In `edit` mode, the text before the first top-level `>` replaces the target's classes. Anything after it is built as new children.
   - In `child`, `sib` and `before` modes, the text is built and inserted at the right place.
   - In `cmd` mode, the text runs as a command pipeline.
2. **Multi-select edit:** WHEN more than one element is selected and edit mode commits, the system shall apply only the class difference (added and removed) to every selected element.
3. **Repeat:** the last change shall be recorded so `.` (with a count) repeats it. The change is one of: a class difference, drop-last, child build or sibling build.

## R4 Selectors
1. `matchSel(doc, query)` shall return the ids of nodes that carry every class in the query.
   - `in:Screen` limits the search to one screen.
   - A trailing `*` in a class matches by prefix.
2. `applyDiff(node, add, rm)` shall match the reference. That includes `rm` entries with a trailing `*`, which remove every class with that prefix.

## R5 Command pipeline
1. `runPipeline(state, line)` shall split the line on `|` and run each command in order. A leading `/x` means `sel x`.
2. The system shall implement every `runCmd` case in the reference, with the same arguments, the same results and the same log text. The cases are:
   - selection and classes: `sel/s`, `add`, `rm`;
   - data: `set`, `toggle`, `inc`, `dec`, `data`;
   - look: `lo`, `hi`, `dark`, `light`, `theme`;
   - view: `play`, `fit`;
   - editing: `dup`, `del`, `undo`, `redo`, `state`, `wrap`;
   - screens: `go`, `run`, `new`, `size`, `name`, `drop`;
   - your vocabulary: `def/ab`, `undef/unab`, `mk`, `kit`, `draw`, `path`, `unpath`;
   - session: `w`, `e!`, `reg`, `q/q!/wq`, `help`.
3. Commands that need the UI shall return effects instead of doing the work:
   - `fit`, `center`, `play`, `run` (with a screen id), `save`;
   - `draw` (with a name), `openBar` (with a mode and seed), `focusCheat`.
4. An unknown command shall log `not a command: <c>` as an error and leave the state unchanged.

## R6 Screens
1. `:new phone|tablet|desktop|canvas [name]` shall create a screen from `DEVS`, using the reference's `NEWSRC` content, and place it to the right of the existing screens (`placeScreens`).
   - `mobile` means phone.
   - The default name is `<Label> <n>`.
2. `:size` shall accept the forms `390x844`, a device name, `w+200` and `h-100`, clamped as in the reference.
   - WHEN the width changes on a screen that isn't a canvas, the system shall set `dev = devFor(w)`.
3. `resizeScreen(state, id, w, h)` and `moveScreen(state, id, x, y)` shall serve the studio's drag handles. A resize sets the device type the same way. `normScreens` keeps the screens at x and y of 40 or more.
4. `:name` renames the current screen. `:drop` deletes a screen, but never the last one.

## R7 Normal-mode keys
1. `normalKey(state, key)` shall take `{ key, ctrl, shift, alt }` and behave like the reference `normalKey`:
   - counts;
   - pending prefixes `d y c g z q @`;
   - `dd yy cc gg gr gm gK gd zz zf`;
   - macros (`qa…q` records, `@a` and `@@` replay, no deeper than 3);
   - `i a Enter I Tab ⇧Tab o O x p P u . / : n N Esc \ Delete ?`.
2. Macro steps shall record both keys and bar commits, so replaying a macro gives the same document.
3. Keys that the reference handles with UI calls (`openBar`, `center`, `fit`, `startDraw`, `runProto`, focusing the cheat search) shall return effects.

## R8 Your vocabulary
1. `:def name classes` (also `:ab`) shall add a user alias. The rules come from the reference `defUser`:
   - the name must match `^[a-z][a-z0-9-]*$`;
   - it must not already be a class;
   - every class in the body must be valid.
2. `:def @name expr` and `:kit name` shall add a user kit. `:kit` serializes the selection with `serNode`. Built-in kits can't be overwritten.
3. `:undef` shall remove a user alias or kit.
4. `:mk name` shall bundle the selection's style classes into an alias.
   - Content, action and data classes are left out.
   - The bundled classes on matching elements are replaced by `name`.
5. `scopeCSS(css)` shall return the scoped CSS text and the set of class names it defines. Each `.c` becomes `.u-c` under `:is(#world,#pStage) .dev`, and `@keyframes` are left alone. Those class names count as valid user classes.
6. `env(state)` shall build the language `Env` from the document. It combines user pats, user kits, CSS class names, paths and screen names. Spec 1's `compile` and `valid` consume it.

## R9 Paths
1. `:path name M…` shall add a user path with view box `0 0 100 100`. `:unpath name` shall remove it.
2. `pathFromPoints(points, box)` shall turn a freehand stroke into a path. It works like the reference drawing tool:
   - normalize the points into a 0–100 box;
   - simplify with `rdp`;
   - smooth with `smoothD`;
   - return `{ d, vb }`.
   The studio uses it for `:draw` and `gd`.

## R10 Save and load
1. `serialize(doc)` shall return JSON `{ v: 1, screens, data, theme, uid, style, user, paths }`.
2. `deserialize(json)` shall accept that format, and also the reference's localStorage save. The reference save has no `v`, and may hold `brand`, `assets` and screens without `x`/`y`.
   - Missing fields get defaults.
   - Screens are placed and normalized.
   - Invalid input returns `{ ok: false, msg }`.
