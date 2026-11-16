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
