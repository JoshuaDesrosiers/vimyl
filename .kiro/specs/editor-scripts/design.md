# Design: Editor Code Mode & Scripting

## Workers
```
ts.worker        TypeScript language service (diagnostics, completions, go-to-def); lib .d.ts for @griddle/*
build.worker     esbuild-wasm: transpile TS → ESM + source map; bundle relative imports between scripts
schema.worker    fresh module realm per extraction: import(blobURL) → extractSchema(exports) → schemas; 500 ms timeout via terminate()
```
- Results flow into the document store. The inspector re-renders only the affected component sections.
- Hot reload message to the play frame: `{ t: "module", file, code, map }`. The frame re-imports via a blob URL, and the core registry swaps class constructors.

## `.grd` language for CodeMirror
A Lezer grammar generated from the EBNF in `grd-language/design.md`, with folding for blocks, highlighting for sprite grids (each palette char tinted with its color), and autocomplete for component types, field names (from schemas) and view-model paths.

## Round trip
Text change → `@griddle/lang` parse (in ts.worker to keep the main thread free) → AST diff → runtime patch ops. Visual edits while Code mode is open → printer → minimal text edits applied to the CodeMirror document (diff-based, preserving the cursor).

## Testing
- Unit: template generation; schema worker timeout; rename refactor.
- Property: for random visual edits, the printed text re-parses to the same AST.
- E2E: create a component, add an `@field`, save, see the field in the inspector, edit it during play.
- Perf: transpile + extract timing in the bench suite.

## Implementation notes (as built)
Where the code differs from the design above, and why.

- **`.grd` language mode.** A hand-built Lezer `Tree` (`code/grd/grd-language.ts`, `buildGrdTree`) made from the token stream of `@griddle/lang`'s lexer, not a generated LR grammar. The `.grd` grammar is newline-sensitive, and an LR(1) grammar for it had conflicts that the lexer already resolves. Folding, grid tinting (`grd-grid-tint.ts`), autocomplete (`grd-complete.ts`) and lint (`grd-lint.ts`) sit on that tree. `@lezer/generator` is not a dependency.
- **Text to visual.** The text is parsed 150 ms after the last key, and the result is applied as one undoable `restoreFile` operation (coalesced as `source:<path>`), not as fine-grained AST-diff patches. A text edit is one undo step in the document history, and a syntax error leaves the last valid scene in place and lists the problem.
- **Visual to text.** As designed: `minimalEdit` (common prefix and suffix) applied to the CodeMirror document. Line breaks are compared as `\n`, so a CRLF file does not look edited.
- **Go to definition** is Ctrl/Cmd+click or F12, so a plain click only places the cursor. Tab is not bound (no keyboard trap); indent with Ctrl+].
- **No command palette.** "New script component" is a File menu item and the `newScript` editor command. The name is validated as PascalCase and unique.
- **Realm isolation.** Each module gets 500 ms in a schema worker, and a worker is terminated on a timeout. After every extraction the worker is replaced and a warm spare starts, so isolation is per worker, not a fresh realm per module inside one worker.
- **Typings** for `@griddle/*` are generated from the packages' `dist` declarations (`scripts/gen-typings.mjs`, `pnpm gen:typings`, output `code/ts/typings.generated.ts`) and `@griddle/engine` maps to `@griddle/core`.
- **Hot reload message** is `{ t: "module", file, code }`. The source map travels inline in `code`; the frame registers it with core `SourceMaps` and calls `hotReload`. Modules are evaluated with `//# sourceURL=griddle-script:<path>`.
- **Source-mapped errors in Safari.** JavaScriptCore leaves the position of evaluated code out of `error.stack`. It sets `line` and `column` on the error instead, and the frame host tags each exported class with `__sourceURL`, so core builds the frame itself (`withEngineFrame` in `scene.ts`).
- **Lazy loading.** CodeMirror, the TypeScript service and the workers are one chunk (`CodeEditorHost`) that loads on the first entry to Code mode. `bundle-budget.test.ts` checks that none of them is in the first load.
