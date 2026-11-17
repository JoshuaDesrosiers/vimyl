# Requirements: Griddle Markup Language (.grd)

## Introduction
`.grd` is the human-readable source format for a Griddle project file. It contains palettes, sprites drawn as character grids, nine-slice rules, view models, script imports, artboards with node trees and **components with serialized fields**, prefabs, timelines and state machines. The editor reads and writes it losslessly. Artists can read it, and git diffs stay clean. The reference output is the live `hud.grd` tab in `design/mockup.html` and `examples/hud.grd`.

## Requirements

### R1: Header
**User story:** As a developer, I want each file to declare its format version, so that tools can reject or migrate it.
1. WHEN a file begins with `griddle <INT>` THEN the parser SHALL record the version.
2. IF the header is missing THEN the parser SHALL emit an error at 1:1 and continue.
3. IF the version is newer than supported THEN the validator SHALL emit an error naming both versions.

### R2: Palettes
**User story:** As a pixel artist, I want single characters mapped to colors, so that I can draw sprites as text.
1. `palette <name> { <char> <color> ... }` SHALL map chars to `#rrggbb`, `#rrggbbaa` or `transparent`.
2. IF a char repeats within a palette THEN the validator SHALL emit an error on the repeat.
3. The chars `{ } # " /` and whitespace SHALL NOT be palette chars.

### R3: Sprites
**User story:** As a pixel artist, I want sprites drawn inline as grids with frames, so that art is readable and diffable.
1. `sprite <name> <W>x<H> [palette=<p>] [fps=<n>] { rows }` SHALL produce frames of W×H. A `---` line SHALL separate frames.
2. IF a row length ≠ W or a frame's row count ≠ H THEN the validator SHALL emit an error stating actual vs expected, with the line number.
3. IF a grid char is not in the palette THEN the validator SHALL emit an error naming the char.
4. `sprite <name> <W>x<H> from "<path>"` SHALL reference an external PNG or Aseprite file.

### R3b: Bitmap fonts
1. `font <name> <W>x<H> [palette=<p>] [advance=<n>] { --- "<char>" rows ... }` SHALL declare a font of equally sized glyph grids. Rows are exactly W chars and each glyph has exactly H rows.
2. IF a glyph repeats a char, is not one visible ASCII char, a row length or row count is wrong, a char is not in the palette, the font has no glyphs, `advance` is not a whole number of at least 1, or the name is `mite`, THEN the validator SHALL emit an error naming the problem and the line.

### R4: Nine-slice rules
1. `nineslice <sprite> { top T right R bottom B left L [fill stretch|tile] }` SHALL attach margins to the sprite.
2. IF `L+R ≥ W` or `T+B ≥ H` THEN the validator SHALL emit an error.

### R5: View models
**User story:** As a developer, I want typed data models, so that scripts and bindings share one source of truth.
1. `viewmodel <Name> { <prop>: <type> [= literal] [range a..b] }` with types `number | text | bool | trigger` SHALL be supported.
2. IF a default does not match the type THEN the validator SHALL emit an error.

### R6: Script imports
1. `script "<relative path>.ts"` SHALL declare a component script module.
2. Component types referenced in the file SHALL resolve to either a built-in component or a class exported by a declared script.
3. IF a component type cannot be resolved THEN the validator SHALL emit a warning, and the printer SHALL preserve the block unchanged.

### R7: Artboards and nodes
**User story:** As a designer, I want a node tree per artboard, so that layout, hierarchy and components live together.
1. `artboard <Name> <W>x<H> [bg=<char>] [label="<text>"] { nodes }` SHALL declare an artboard. The optional `label` is the accessible name of the artboard's canvas (added by `a11y-runtime`, R5.1).
2. Node forms SHALL include:
   - `camera <id>`
   - `rect <id> at X,Y size WxH fill=<char>`
   - `sprite <id>[: <sprite>] at X,Y` (without `: <sprite>`, the id is the sprite name; to place several nodes with one sprite, use the explicit form)
   - `nineslice <id>: <sprite> at X,Y size WxH`
   - `text <id> [at X,Y] ["literal"] [color=<char>] [align ...] [font=<name>] [size=<1..8>] [bind ...]` (`size` is a whole-number glyph scale, default 1; `font` is `mite` or a declared font; the validator emits `grd/text-size` and `grd/unknown-font`)
   - `progress <id>: <sprite> bind <expr>`
   - `group <id>`
3. Any node MAY have a `{ ... }` body containing child nodes and/or component blocks.
4. Node ids SHALL be unique per artboard.
5. An artboard MAY start with one `physics { gravity X,Y  scale N  rate N  layers [a, b]  deterministic true|false }` block holding its physics world settings (added by the `physics-rapier` spec). Every setting is optional and the block prints in that order.
   - `gravity` is in px/s², `scale` is pixels per meter (> 0), `rate` is steps per second (a whole number from 1 to 240).
   - `layers` names the collision layers in bit order, at most 16 including `default`, which exists even when it is not listed. Names are `snake_case` and unique.
   - The validator SHALL emit an error for an out-of-range value, a repeated layer or more than 16 layers.

### R8: Components
**User story:** As a developer, I want components with serialized fields on nodes, so that behavior is data-driven and editable in the inspector.
1. A component block SHALL be `<ComponentType> [disabled] { <field>: <value> ... }` inside a node or prefab body. Order is preserved and significant.
2. Field values SHALL support: numbers, booleans, identifiers (enums, palette chars, node ids, prefab names, view model names), strings, `X,Y` vectors and `[a, b]` lists.
3. The printer SHALL write **only fields that differ from the component's defaults**, in schema order.
4. IF a field is not in the component's schema THEN the validator SHALL emit a warning, and the printer SHALL keep it.
5. IF a value does not match the field type or violates min/max THEN the validator SHALL emit an error.
6. `disabled` SHALL round-trip.

### R9: Prefabs
1. `prefab <Name>: <sprite> { components and child nodes }` SHALL declare a spawnable template.
2. Fields of type `prefab` SHALL resolve to declared prefabs.

### R10: Timelines
1. `timeline <name> <N>f fps=<n> [loop] { <node>.<prop>  <frame>:<value> ... }` SHALL declare hold-key tracks.
2. IF a key frame ≥ N, or the node/property is unknown, THEN the validator SHALL emit an error.

### R11: State machines
1. `machine <Name> { initial <s>  state <s> { play <timeline> ... }  <from|*> -> <to> (when <expr> | on <trigger> | after end | after <n>ms) }` SHALL be supported.
2. The validator SHALL check references, warn on unreachable states, and require exactly one `initial`.
3. A `when` condition MAY read the interaction state of an artboard node with `<node_id>.hovered`, `<node_id>.pressed` or `<node_id>.focused` (added by `runtime-player`, which feeds the values from the pointer and from assistive technology). Each is a boolean and combines with `and`, `or`, `not` and comparisons like any other path. A view model that has the same name as the node id wins (`Menu.hovered` is the view model property when a view model `Menu` is declared).
4. The validator SHALL emit an error (`grd/expr-unknown-node`) when the node id is not a node of any artboard, and an error (`grd/expr-input-context`) when such a path is used anywhere but a machine `when` condition (bindings, templates). A node input is not a trigger: `on <node>.pressed` is `grd/machine-unknown-trigger`.

### R12: Expressions and bindings
1. Expressions SHALL support literals, `ViewModel.prop` paths, arithmetic, comparisons, `and/or/not` and parentheses. No calls.
2. Template strings in `bind "SCORE {Player.score}"` SHALL interpolate paths.
3. Expressions SHALL be type-checked.

### R13: Diagnostics, printing, performance
1. Every diagnostic SHALL carry severity, message, line, column, length and an optional hint.
2. The parser SHALL recover and report all errors in one pass. It SHALL never throw.
3. FOR ALL valid ASTs, `parse(print(ast))` SHALL equal `ast` (spans ignored), and `print` SHALL be idempotent.
4. Parsing a 1 MB file SHALL take ≤ 50 ms on desktop (benchmark), using a single pass with no regex backtracking hot spots.
5. Comments `//` SHALL be preserved so editor round-trips keep them: as leading comments of the declaration, node, component or list item they precede, and as trailing comments of the enclosing block when they appear before its closing `}`.
