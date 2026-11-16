# Requirements: Engine & Component System

## Introduction
`@griddle/core` provides the scene graph, a Unity-style component model, prefabs, the fixed-step loop, timelines, state machines and data bindings. Users write components as TypeScript classes. Properties marked with `@field` are serialized into `.grd`, shown in the inspector with typed controls, and editable while playing. Built-in components (physics, effects, camera, post) use the same system.

## Requirements

### R1: Component model
**User story:** As a game developer, I want to attach behaviors to nodes as components, so that I can compose objects from reusable parts.
1. Every node and prefab SHALL hold an ordered list of component instances. Order SHALL determine execution order within a phase.
2. A component SHALL be enable-able and disable-able at runtime and in the editor, with `onEnable`/`onDisable` fired accordingly.
3. Components SHALL access siblings via `this.get(Type)`, `this.getAll(Type)` and `this.require(Type)` (the last throws a diagnostic at load if missing).
4. Components SHALL access `this.node`, `this.scene`, `this.time` (`now`, `dt`, `frame`), `input` and data models.
5. Adding the same component type twice SHALL be allowed unless the class declares `static unique = true`.

### R2: Lifecycle
1. The engine SHALL call `awake` (on instantiate), `start` (before the first update), `fixedUpdate(dt)` (60 Hz fixed), `update(dt)`, `lateUpdate(dt)` and `onDestroy`, in that order per frame.
2. Collision callbacks `onCollisionEnter/Exit` and `onTriggerEnter/Exit` SHALL be delivered after the physics step and before `update`.
3. An exception in a user component SHALL disable only that component instance, report a diagnostic with a stack mapped to the `.ts` source, and keep the scene running.

### R3: Serializable fields
**User story:** As a developer, I want to declare editable fields with one decorator, so that designers can tune values without touching code.
1. `@field(opts?)` SHALL register metadata: key, type (inferred from the initializer when omitted: number, bool, text), default (the initializer), min, max, step, options, tooltip, `of` (for lists).
2. Supported types: `number, int, bool, text, enum, color` (palette char), `node, prefab, data, asset, vec2, list`.
3. `extractSchema(moduleExports)` SHALL return a `ComponentSchema` for every exported `Component` subclass without running its lifecycle.
4. Reference fields (`node`, `prefab`, `data`, `asset`) SHALL resolve to live objects at `awake`. IF a reference cannot be resolved THEN a diagnostic SHALL be emitted and the field SHALL be `null`.
5. Editing a field in the inspector during play SHALL update the live instance on the next frame without restarting the scene.
6. FOR ALL schemas and values, serialize → `.grd` → parse → deserialize SHALL be the identity (property test).

### R4: Prefabs and pooling
1. `prefab.spawn({ parent, x, y, ...fieldOverrides })` SHALL instantiate the template, including components with copied field values.
2. Destroyed prefab instances SHALL return to a per-prefab pool. Steady-state spawn/destroy cycles SHALL cause zero allocations.
3. `node.destroy()` SHALL be deferred to the end of the frame.

### R5: Scripts in the editor
1. Saving a `.ts` file SHALL transpile it in a worker (esbuild-wasm) and hot-swap the class. Existing instances SHALL keep field values whose keys and types still match.
2. Creating a "New script component" SHALL scaffold a class file with a sample `@field` and add it to the selected node.
3. TypeScript errors SHALL appear as diagnostics, without crashing the editor or the running scene.

### R6: Loop, timelines, machines, bindings
1. The loop SHALL use a fixed-step accumulator (60 Hz) with a max of 5 catch-up steps, and clamp `dt` after a tab switch.
2. Timelines SHALL use hold keys. State machines SHALL follow the `grd-language` semantics (trigger transitions first, then `when` in order, then `after`; first match wins; at most one transition per tick).
3. Bindings SHALL recompute only when their source paths change (dirty tracking).

### R7: Performance
1. A scene of 500 nodes × 4 components SHALL run `update` dispatch in ≤ 0.5 ms on desktop (benchmark).
2. Lifecycle dispatch SHALL skip components that do not override a hook (method tables built per class at registration).
3. Steady-state frames SHALL allocate nothing.
