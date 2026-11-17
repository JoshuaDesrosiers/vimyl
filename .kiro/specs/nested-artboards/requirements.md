# Requirements: Nested Artboards

## Introduction
An artboard can be placed inside another artboard as a live **instance**, like a reusable component: a "Button" artboard with its own timelines, state machine and view model, placed many times in a "Menu" artboard, each instance with its own state and data. This is Griddle's answer to component reuse at design time (prefabs remain the runtime-spawn mechanism).

## Requirements

### R1: Language
1. A new node form `artboard_instance <id>: <ArtboardName> at X,Y` SHALL place an instance. The body MAY contain `bind <childVM>.<prop> = <expr>` lines (parent data flowing in), `on <childVM>.<trigger> -> <parentVM>.<trigger>` lines (child triggers bubbling out), and components.
2. The validator SHALL reject unknown artboard names, cycles (A contains B contains A, at any depth: `grd/artboard-cycle` naming the chain), type mismatches in binds, and unknown view-model paths.
3. Instances SHALL participate in timelines (`<id>.x/.y/.visible/.opacity` if present) and machines (`when <id>.<childVM>.<prop>`), using existing grammar paths.
4. Grammar first: update `grd-language` requirements/design, parser, validator, printer and property tests (round trip, no-crash fuzz) before runtime work.

### R2: Runtime
1. Each instance SHALL own an independent scene sub-tree: its own view-model instance, state machines, timelines, script components and node inputs. Two instances of the same artboard never share state.
2. Data flow: binds evaluate in the parent each tick (dirty-only) and write the child's view model; child triggers fire the mapped parent triggers in the same tick, after the child's machines step.
3. Rendering: instances SHALL draw into the parent's single draw list at their position (no extra render target, no extra draw call), clipped to the child artboard's rectangle, with the child's camera ignored (the parent camera applies). Post effects of the child's camera are ignored; only the root artboard's camera post stack runs.
4. Physics: an instance's bodies join the parent's physics world, offset by the instance position.
5. Accessibility: an instance's `Accessible` nodes appear in the parent's mirror in reading order at their on-screen rectangles.
6. Player API: `player.instance("btn1").data("Button")` reaches an instance's view model; events from instances bubble to `player.on("event")` with the instance path.
7. Performance: 50 instances of a 20-node artboard SHALL render and step in ≤ 0.5 ms (desktop) with 0 B steady-state allocation; instances share atlas, sprites and compiled machines (only state is per instance).

### R3: Editor
1. The Assets/Artboards panel SHALL let you drag an artboard onto the stage to create an instance (also via the add-node menu and keyboard).
2. The inspector for an instance SHALL show its artboard, position, and a **Bindings** section listing the child's view-model props with a field to bind each to a parent expression (autocomplete), and its triggers with a parent trigger to forward to.
3. Double-click (or Enter) on an instance SHALL open its artboard in a tab ("edit in place" breadcrumb `Menu › btn1 (Button)`), with the parent shown dimmed behind via a 50% dither when the child fits.
4. Edits to the child artboard update every instance live.
5. The hierarchy shows instances with an artboard icon and the referenced name; instances cannot be expanded into the child's nodes (they are edited in the child artboard).

### R4: Export
1. Bundles SHALL include every artboard reachable from the exported one, once, and nothing else.
