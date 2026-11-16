# Design: Export Targets

## Pipeline (export.worker)
```
AST + scripts ─▶ validate ─▶ compile GriddleBundle (strip editor data, prune unused assets)
             ─▶ esbuild bundle scripts (entry imports only used built-in component modules)
             ─▶ target writer (esm | react | webcomponent | html | png | gif | spritesheet)
             ─▶ size report vs budgets ─▶ zip (fflate) or individual file download
```
- Typings: view models generate `interface PlayerData { name: string; hp: number; score: number; isHurt(): void }` into `index.d.ts`.
- Single-file HTML: the runtime and scripts are inlined as one module script. The bundle is a base64 typed-array container. Rapier `-compat` already embeds its wasm, so it's included only when `uses.physics`.
- GIF: the runtime renders frames headless into an OffscreenCanvas (or a 2D fallback). A palette-exact GIF encoder needs no quantization because the frames are palette-indexed. APNG is optional.
- Spritesheet: frames are packed with the same shelf packer as the atlas. The JSON follows a documented `{ frames: [{ x, y, w, h, duration }], tags: [...] }` format.

## Testing
- Golden: exported PNG/GIF frames equal the runtime native buffers.
- E2E: each target loads and plays the demo scene on all 3 engines. The single-file HTML runs from `file://` and inside a sandboxed iframe.
- Size: report numbers asserted against budgets in CI.
