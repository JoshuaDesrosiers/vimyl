# Design: Engine & Component System

## Public API (`@griddle/engine` re-exports `@griddle/core`)
```ts
export abstract class Component {
  static unique?: boolean;
  readonly node: SceneNode; readonly scene: Scene; readonly time: Time;
  enabled: boolean;
  get<T extends Component>(type: Ctor<T>): T | null;
  getAll<T extends Component>(type: Ctor<T>, out?: T[]): readonly T[];   // pass `out` to reuse an array in hot code
  require<T extends Component>(type: Ctor<T>): T;
  // lifecycle (all optional)
  awake?(): void; start?(): void; fixedUpdate?(dt: number): void; update?(dt: number): void; lateUpdate?(dt: number): void;
  onEnable?(): void; onDisable?(): void; onDestroy?(): void;
  onCollisionEnter?(c: Collision): void; onCollisionExit?(c: Collision): void;
  onTriggerEnter?(c: Collision): void; onTriggerExit?(c: Collision): void;
}

export function field(opts?: FieldOptions): <T>(_: undefined, ctx: ClassFieldDecoratorContext) => void;
export function extractSchema(mod: Record<string, unknown>): ComponentSchema[];
export interface Prefab { spawn(o?: SpawnOptions): SceneNode }
export const input: { axis(name: "x" | "y"): number; pressed(action: string): boolean; held(action: string): boolean; released(action: string): boolean; readonly pointer: { x: number; y: number; down: boolean } };
export function rand(a: number, b: number): number; export function chance(p: number): boolean; export function clamp(v: number, a: number, b: number): number;
```
`@field` uses **TC39 standard decorators** and stores metadata on `context.metadata` (`Symbol.metadata`, polyfilled when absent). The default is captured by instantiating the class once with a stub node inside `extractSchema` (no lifecycle methods are called).

## Scene graph data layout
- Nodes are objects for the editor/API, backed by a **transform SoA** (`Float32Array` x, y; `Uint8Array` flags) for hot loops.
- The component registry builds, per class, a bitmask of overridden hooks. The dispatcher keeps one dense array per hook (`fixed`, `update`, `late`) holding only components that implement it, in registration order (which is the node's component order). A component stays in its lists while disabled; the phase loops skip it with one flag test (`__run`), so enable/disable is O(1) and execution order never changes. Destroyed components are dropped by an in-place compaction once enough pile up. Cold hooks (`awake`, `start`, `onEnable`, ...) are called directly, guarded by the bitmask.
- Deferred operations are queued and flushed at defined points: `start` before the fixed phase and again before `update`, collision events after each physics step, destroys at the end of the frame. A component created during a phase is appended to the lists but skipped until its `start` ran.

## Frame order
```
input sample
fixedUpdate × n (accumulator) ─▶ physics.step ─▶ collision callbacks
update
state machines ─▶ timelines ─▶ bindings (dirty only)
lateUpdate
render (backend)  ─▶ a11y mirror sync (dirty only)
flush deferred destroy/spawn
```

## Serialization
- `serialize(instance, schema)` writes non-default fields only. `deserialize(block, schema)` fills defaults, coerces types and reports mismatches as diagnostics.
- Unknown fields are kept in `instance.__extra` and re-emitted, so they survive a script rename or rollback.
- Hot reload: the new schema is diffed against the old one. Matching key+type values are kept (and coerced into a changed `min`/`max`), new keys get defaults, removed keys move to `__extra` (when they held a non-default value), and a key whose type changed restarts at the new default. A key that returns later is read back from `__extra`.

## Error isolation
Each user hook call is wrapped. On a throw, the instance is disabled, a diagnostic is emitted with a source-mapped stack (esbuild source maps), and the frame continues. Only dev builds have the wrapper. Production exports call hooks directly for speed.

## Testing
- Property: serialize/deserialize identity for random schemas and values; hot-reload schema diff keeps every matching field.
- Property: random sequences of spawn/destroy/enable keep the dispatcher lists equal to a naive recompute.
- Unit: lifecycle order, deferred destroy, `require` diagnostics, exception isolation.
- Bench: `bench/dispatch.bench.ts` (500 × 4 components), plus a heap snapshot check for zero steady-state allocation.

## Implementation notes (as built)

### Units and time
- `time.now` is in **milliseconds**, `time.dt`, `time.fixedDt` and the `dt` argument of the hooks are in **seconds** (scripts compare `now` with fields such as `coyoteMs`). `time.scale` is the game-speed multiplier (a11y); `time.frame` counts frames.
- State machines, timelines and standalone playbacks use whole milliseconds (`now | 0`). Small integers cross function calls without boxing, which is what makes a steady frame allocate nothing.
- `advance(dt)` passes the caller's own `dt` to the hooks untouched when no clamp or scale applies, and passes the constant 1/60 to `fixedUpdate`, for the same reason.

### Fields and references
- Type inference: number → `number`, boolean → `bool`, string → `text`, `{x, y}` → `vec2`, array → `list` (item type from `of` or the first item). Everything else needs `type`.
- Reference fields (`node`, `prefab`, `data`, `asset`) hold a **name** after deserialization and the live object after `awake`. A field with no initializer defaults to `""` (nothing assigned; resolves to `null` without a diagnostic) for `node` and `asset`, and to its own name with the first letter upper-cased for `prefab` and `data` (`player` → `Player`, `gem` → `Gem`). `@field({ default: "ghost" })` or a string initializer sets the default name. A name that does not resolve gives a `core/unresolved-reference` warning, the field is `null`, and the name is kept in `__unresolved` so saving does not lose it. Node names resolve inside the prefab instance first.
- Number fields clamp to `min`/`max` and `int` fields round, with a `core/field-coerce` warning, when read from a file. `NaN`/`Infinity` cannot be written to `.grd`: such a live value is left out and reads back as the default.
- `FieldSchema` in `@griddle/lang` gained `step?: number` (inspector increment). It does not change the `.grd` syntax.

### Registry
- `RuntimeRegistry` (name → class, hook mask, schema) is what a shipped game uses; its schemas are written at export time. `ComponentRegistry extends RuntimeRegistry` adds `registerClass` / `registerModule` / auto-registration via `extractClass`, for the editor and tests. Names are module export names, so they survive minification.
- `extractModule(mod)` returns classes and diagnostics; `extractSchema(mod)` returns just the schemas. A field that cannot be typed, an `int` that starts at 1.5, an `enum` without options, a static or `#private` field: each is a `core/field-schema` diagnostic and the field is left out. A class whose constructor throws registers with no fields.

### Prefabs
- `spawn({ parent, x, y, ...overrides })`: any other key is a field override. `"Pickup.score"` targets one component type, a bare `score` targets every component on the root that declares it. Unknown keys and values of the wrong type produce diagnostics and leave the template value.
- A pooled instance keeps its node and component objects. On reuse every node value and `@field` is reset from the template, `awake` runs again and `start` runs again. State a script keeps outside `@field`s is **not** reset; initialize it in `awake`, `start` or `onEnable`. An instance that lost a child on its own (`child.destroy()`) is freed instead of pooled.
- Hot paths avoid `arr.length = 0` and `splice`: V8 drops the backing store and the next `push` allocates. `Queue` and `removeItem` in `arrays.ts` keep capacity.

### Collisions
- `Collision` is `{ node, body, normal, point }` and describes the **other** participant. `point` (artboard px) was added by `physics-rapier` (R4.1). `PhysicsBody` (`velocity`, `grounded`, `applyImpulse`) is the interface `@griddle/physics` implements. The physics adapter calls `scene.pushCollision(kind, target, other, body, nx, ny, px, py)` during its step (`px, py` default to 0); events are delivered after each step and before `update`.

### Data
- View model property writes clamp to the declared `range`, convert the type (`Number`, `String`, `Boolean`) and ignore `NaN`. Each property has a version counter; a binding stores the versions it read and recomputes only when one moved. A `trigger` is a function on the data object, consumed by the first machine step after it fired.
- A timeline writes a track only when its active key changes. When a state is left, the properties its timelines wrote return to their base values and the bindings that target them are marked dirty, so the bound value takes over again.
- Machine transitions are tried in three passes: all `on`, then all `when`, then all `after`, each in declaration order; the first eligible match wins.

### Errors
- Hot hooks (`fixedUpdate`, `update`, `lateUpdate`) are wrapped in `try/catch` only when `scene.dev` is true (the default). Exports pass `dev: false` and call the hooks directly. Cold hooks and collision callbacks are always guarded. `require` throws a `RequireError` that carries the `core/missing-component` diagnostic; the guard around `awake` reports it and disables the requester.
- `scene.sourceMaps` is `null` in shipped games. The editor sets a `SourceMaps`; the diagnostic's `stack` is then mapped to `.ts` positions and its span points at the first mapped frame.

### Scope split with `editor-scripts`
`hotReload(scene, name, ctor)` swaps classes in a running scene and `scene.setField` queues inspector edits. Transpiling in a worker (esbuild-wasm), the "New script component" scaffold and the TypeScript language service (R5.1 transpile, R5.2, R5.3) belong to `editor-scripts`; it calls these entry points.

### Budgets as measured
- Dispatch, 500 nodes × 4 components all running `update`: about 0.03 ms per frame (budget 0.5 ms). With dev-mode `try/catch`: about 0.06 ms.
- Zero steady-state allocation is checked with V8 heap statistics and a GC observer over 5000 frames after a 20000-frame warm-up (`alloc.test.ts`).
- Size: the code a shipped game imports (`size-entry.ts`) is 13.9 kB min+gz against the engine's 14 kB share of the 25 kB runtime budget. Editor-side tooling in the same package is tree-shaken out of it.

### Testing
`@griddle/engine` resolves to this package through an alias in `vitest.config.ts`. The built-in components that `examples/scripts/*.ts` import from `@griddle/physics` and `@griddle/fx` are replaced by the stand-ins of `example-fakes.ts` until those specs land; the tests check that the fakes declare the same fields as `BUILTIN_SCHEMAS`.

### Added by `fx-post-camera`
- **Pooled reset allocates nothing, in every scene.** Recycling a prefab instance used to cost one heap number (16 B) per fractional `@field`, plus more for `vec2` and `list` fields, from the second scene of a process on. The reset read each field's current value to pass to `liveFromValue`, and a generic load of a double field boxes a fresh number once the optimizing compiler no longer inlines the access (a state that more scenes with more component shapes bring about). Now `assignLive` reads the current value only for `vec2` and `list` fields (which update in place); `vec2` fields hold a `LiveVec` (one object shape, copied from a cached template vector); lists update by index instead of `length = 0` and `push`; `SceneNode.restore` writes the transform arrays directly. `alloc.test.ts` has a regression test that makes several scenes first and then checks a prefab with fractional, `vec2`, `list`, `node`, text and bool fields recycles at 0 B. No budget was changed.
- `loadScene` adopts the **first** `camera` node as the scene camera and leaves later ones in the tree (extra cameras of `@griddle/fx`). It used to adopt each and free the previous one.
- `fields(Class, table)` is exported (the programmatic form of `@field`, moved from `@griddle/physics`). `Scene.allComponents` and `Dispatcher.runnable` (used only by tests) were removed to keep the shipped path at 13.94 kB of its 14 kB.
