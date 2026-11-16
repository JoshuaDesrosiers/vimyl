# Design: Runtime Player & React Bindings

## Bundle format
`GriddleBundle` is produced by `@griddle/lang` + `@griddle/core` at export:
```ts
interface GriddleBundle {
  v: 1;
  atlas: { w: number; h: number; index: Uint8Array };          // packed sprites
  palettes: Record<string, Uint32Array>;
  artboards: ArtboardData[];                                  // nodes in SoA-ready arrays
  components: { type: string; node: number; fields: unknown[] }[]; // positional fields (schema order)
  timelines: TimelineData[]; machines: MachineData[]; viewModels: ViewModelData[];
  scripts: string[];                                          // module specifiers bundled alongside
  uses: { physics: boolean; fx: string[] };
}
```
It is serialized as a compact binary container: a JSON header plus typed-array blobs. Loading skips the lexer, parser and validator entirely.

## Mount flow
```
mount → pick backend (feature detect) → upload atlas + palettes
      → instantiate scene (core) → await physics if uses.physics
      → a11y mirror → start loop (requestAnimationFrame, fixed-step core)
```
Shared caches (shader programs per GL context, the Rapier module) live in module scope, keyed by context.

## Web component
`class GriddlePlayer extends HTMLElement` with `observedAttributes = ["src","artboard","backend","fit","autoplay"]`. `data-*` attributes are parsed on `attributeChangedCallback`. It uses a shadow DOM containing the canvas and the a11y mirror.

## React
`useEffect` mounts once per `src`/`artboard`. A `useLayoutEffect` diffs the `data` prop shallowly per view model and assigns changed fields. Event props are kept in refs, so callbacks can change without remounting.

## Testing
- Unit: data proxy writes mark dirty; destroy releases everything (leak test with 100 mount/destroy cycles).
- E2E: the web component in a sandboxed iframe on all 3 engines; React SSR render + hydrate.
- Size: `size-limit` config for the core, physics and fx chunks.
