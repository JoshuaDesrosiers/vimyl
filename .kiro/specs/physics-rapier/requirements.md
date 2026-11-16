# Requirements: Physics (Rapier)

## Introduction
`@griddle/physics` integrates the Rapier 2D physics engine (Rust compiled to WebAssembly, via `@dimforge/rapier2d-compat`) as components: RigidBody, colliders and joints. It is pixel-aware: positions snap to whole pixels at render, and colliders are authored in pixels.

## Requirements

### R1: Loading and compatibility
1. The Rapier wasm SHALL be loaded lazily, only when a scene contains a physics component. Scenes without physics SHALL NOT download it.
2. The package SHALL use `@dimforge/rapier2d-compat`, so it works without bundler wasm config and without SharedArrayBuffer/COOP/COEP (itch.io, iframes).
3. Loading SHALL be awaited before the first `fixedUpdate`. A load failure SHALL surface a diagnostic and run the scene without physics.

### R2: Units and world
1. Authoring units SHALL be pixels. The adapter SHALL convert using a world scale (default 16 px = 1 m) set on the artboard.
2. Gravity, scale and step rate (default 60 Hz fixed) SHALL be artboard settings shown in the inspector.

### R3: Components
1. `RigidBody { body: dynamic|kinematic|fixed, gravityScale, linearDamping, angularDamping, lockRotation, ccd, mass }` SHALL map to Rapier rigid bodies.
2. `BoxCollider { width, height, offsetX, offsetY, restitution, friction, density, sensor, layer, mask }`, `CircleCollider { radius, ... }` and `CapsuleCollider` SHALL map to Rapier colliders.
3. `layer`/`mask` SHALL map to collision groups. Named layers SHALL be editable on the artboard.
4. Joints (`FixedJoint`, `RevoluteJoint`, `PrismaticJoint`, `RopeJoint`) SHALL be available as components referencing another node.
5. `RigidBody` SHALL expose `velocity` (read/write, px/s), `applyImpulse`, `applyForce`, `teleport(x, y)` and `grounded` (contact normal test against layers).
6. Field edits during play SHALL apply to the live Rapier objects without recreating the world.

### R4: Events
1. Contact and intersection events SHALL be drained after each step and dispatched as `onCollisionEnter/Exit` and `onTriggerEnter/Exit` with `{ node, body, normal, point }`.
2. Event objects SHALL be pooled (zero steady-state allocation).

### R5: Pixel correctness
1. Render positions SHALL be `Math.round` of physics positions. Physics state SHALL never be rounded.
2. A body resting on a fixed collider SHALL show no visible jitter across 10k steps (property test).
3. A character controller helper (`KinematicMover`) SHALL provide slope- and step-aware movement in whole pixels for platformers.

### R6: Tooling
1. The editor SHALL show a collider debug overlay (solid = solid, dashed = sensor) toggled from the stage bar.
2. Physics SHALL be deterministic for a given input sequence when `deterministic: true` (uses `rapier2d-deterministic-compat`), enabling replays and tests.
