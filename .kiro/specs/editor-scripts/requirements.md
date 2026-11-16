# Requirements: Editor Code Mode & Scripting

## Introduction
Code mode shows the live `hud.grd` and every component script in tabs, with a real code editor. Scripts are TypeScript component classes. The editor transpiles them in a worker, extracts `@field` schemas for the inspector, and hot-reloads them into the running scene.

## Requirements

### R1: Code editor
1. Tabs: the open `.grd` file(s) plus every script declared via `script "..."`. Active tab styling per design-system.md.
2. The editor component SHALL be CodeMirror 6 with:
   - a theme matching the IDE syntax colors;
   - TypeScript language support;
   - a `.grd` language mode (Lezer grammar generated from the `grd-language` spec).
3. `.grd` editing in Code mode SHALL round-trip with the visual editor. Text edits re-parse (debounced 150 ms) and update the scene. Parse errors show inline, and the last valid scene stays live.
4. TypeScript diagnostics SHALL come from a TS language service running in a worker, with types for `@griddle/engine`, `@griddle/physics` and `@griddle/fx` preloaded.
5. Go to definition: clicking a component type in `.grd` opens its script.

### R2: Components from scripts
1. "New script component" (left panel +, Add Component menu, or the command palette) SHALL create `scripts/<Name>.ts` from a template, add `script` to the `.grd`, and optionally attach it to the selection.
2. On save, the worker SHALL transpile with esbuild-wasm (decorators, source maps), run `extractSchema` in an isolated worker realm, and publish `ComponentSchema`s to the inspector.
3. Hot reload: the play frame receives the new module and swaps classes. Instances keep matching field values (see `engine-components` R5).
4. Renaming a class SHALL offer to update all `.grd` references.
5. Runtime exceptions SHALL show in a Problems panel with source-mapped locations, and clicking jumps to the code.

### R3: Safety
1. Scripts SHALL run only inside the sandboxed play iframe and the schema-extraction worker, never in the editor's main realm.
2. The extraction worker SHALL time out after 500 ms per module (infinite loops in constructors) and report a diagnostic.

### R4: Performance
1. Transpile + schema extraction ≤ 100 ms for a typical component on desktop.
2. Code mode loads its CodeMirror and TS worker chunks lazily, on first entry.
