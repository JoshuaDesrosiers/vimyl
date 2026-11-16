# Design: Engine & Component System

## Public API (`@griddle/engine` re-exports `@griddle/core`)
```ts
export abstract class Component {
  static unique?: boolean;
  readonly node: SceneNode; readonly scene: Scene; readonly time: Time;
  enabled: boolean;
  get<T extends Component>(type: Ctor<T>): T | null;
  getAll<T extends Component>(type: Ctor<T>): readonly T[];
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
export const input: { axis(name: "x" | "y"): number; pressed(action: string): boolean; held(action: string): boolean };
export function rand(a: number, b: number): number; export function chance(p: number): boolean; export function clamp(v: number, a: number, b: number): number;
```
`@field` uses **TC39 standard decorators** and stores metadata on `context.metadata` (`Symbol.metadata`, polyfilled when absent). The default is captured by instantiating the class once with a stub node inside `extractSchema` (no lifecycle methods are called).

## Scene graph data layout
- Nodes are objects for the editor/API, backed by a **transform SoA** (`Float32Array` x, y; `Uint8Array` flags) for hot loops.
- The component registry builds, per class, a bitmask of overridden hooks. The dispatcher keeps one dense array per hook (`updateList`, `fixedList`, ...) holding only components that implement it. Enable/disable swaps-and-pops in O(1).
- Deferred operations (spawn, destroy, enable changes during iteration) are queued and flushed at the end of each phase.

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
- Hot reload: the new schema is diffed against the old one. Matching key+type values are kept, new keys get defaults, and removed keys move to `__extra`.

## Error isolation
Each user hook call is wrapped. On a throw, the instance is disabled, a diagnostic is emitted with a source-mapped stack (esbuild source maps), and the frame continues. Only dev builds have the wrapper. Production exports call hooks directly for speed.

## Testing
- Property: serialize/deserialize identity for random schemas and values; hot-reload schema diff keeps every matching field.
- Property: random sequences of spawn/destroy/enable keep the dispatcher lists equal to a naive recompute.
- Unit: lifecycle order, deferred destroy, `require` diagnostics, exception isolation.
- Bench: `bench/dispatch.bench.ts` (500 × 4 components), plus a heap snapshot check for zero steady-state allocation.
