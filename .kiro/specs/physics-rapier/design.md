# Design: Physics (Rapier)

## Loading
```ts
let rapier: typeof import("@dimforge/rapier2d-compat") | null = null;
export async function ensurePhysics() {
  if (!rapier) { rapier = await import("@dimforge/rapier2d-compat"); await rapier.init(); }
  return rapier;
}
```
`@griddle/runtime` calls `ensurePhysics()` only if the loaded scene's component types intersect the physics set. The dynamic import is a separate chunk.

## World sync
- One `World` per artboard. A component → handle map is kept in typed arrays indexed by node slot.
- `fixedUpdate` phase: push kinematic targets and script-written velocities → `world.step(eventQueue)` → read back translations into the transform SoA (float) → drain events → dispatch.
- Render reads `Math.round(x)`/`Math.round(y)` from the SoA.
- Unit conversion is applied only at the boundary (`px / scale`, `m * scale`).

## Grounded test
After the step, iterate the body's contact pairs. `grounded = any contact with normal.y < -0.7` against layers in `groundMask`. The result is cached per step.

## KinematicMover
Wraps Rapier's `KinematicCharacterController`, configured with `snapToGround`, `maxSlopeClimbAngle` and `autostep` in pixels. Moves are applied in whole-pixel deltas after accumulation, to avoid shimmer.

## Editor overlay
`physics.debugRender()` returns line buffers. The editor draws them over the scaled view, colored white, with sensors dashed.

## Testing
- Property: random resting stacks → no pixel-position change over 10k steps.
- Property: falling at ≤ 1 px/step never skips a rendered row.
- Unit: unit conversion round trip; events enter/exit pairing; live field edits update the Rapier objects.
- Determinism: same input log → identical state hash after 10k steps (deterministic build).
- Bench: 200 dynamic bodies, ≤ 1 ms step on desktop.

## Implementation notes (as built)

### Package layout and API
- `@griddle/physics` depends on `@griddle/core` and `@griddle/lang` and has `"sideEffects": false`. Each concrete component sits in a file of its own (`rigid-body.ts`, `box-collider.ts`, `circle-collider.ts`, `capsule-collider.ts`, `fixed-joint.ts`, `revolute-joint.ts`, `prismatic-joint.ts`, `rope-joint.ts`, `kinematic-mover.ts`), with `colliders.ts` and `joints.ts` as barrels. A game that imports only `RigidBody` and `BoxCollider` ships only those.
- `PhysicsWorld` (`world.ts`) is the per-scene world and implements core's `PhysicsStepper`. `attachPhysics(scene, rapier, settings)` creates it and activates the components the scene already has; `loadSceneWithPhysics(file, { registry })` is `loadScene` plus the lazy part (see Loading). `worldOf(scene)` finds it, `world.dispose()` frees the wasm.
- Tools that act on a running world are plain functions so a shipped game does not carry them: `configure(world, partial)` (gravity and rate at once, a new scale or layer list rebuilds the Rapier objects from the components), `stateHash(world)` (position, velocity and rotation of every active body, bit for bit), `debugRender(world, lines)`.
- `ColliderBase`, `JointBase` and `PhysicsPart` are internal. They are not exported from the package, so `registry.registerModule(physicsComponents)` lists exactly the nine components.
- The built-ins declare their fields with `fields(Class, table)` in a `static {}` block (`fields.ts`), the programmatic form of `@field`. The metadata is identical (a test extracts the schemas from the classes and compares them with `BUILTIN_SCHEMAS`), the decorator helpers are not shipped, and a class that a bundle drops takes its metadata with it.

### Artboard settings: `.grd` changed first
The spec asked for gravity, scale and step rate "on the artboard", and `.grd` had nowhere to put them. Per the roadmap rule, `grd-language` was updated first (R7.5, grammar, AST, parser, printer, validator, property tests): an artboard may start with one block

```grd
artboard Hud 96x64 bg=k {
  physics { gravity 0,300  scale 16  rate 60  layers [player, enemy, pickup]  deterministic false }
```

`layers` names the collision layers in bit order (at most 16; `default` always exists and is added in front when not listed). `deterministic` is the R6.2 switch. `physicsSettings(node, overrides)` reads the block, `physicsNode(settings)` writes it back for the inspector (default values are left out).

### Loading (R1)
- `ensurePhysics({ deterministic?, loader? })` imports `@dimforge/rapier2d-compat` (or the deterministic build) with a dynamic `import()` the first time, shares one load between callers and does not remember a failure. `loader.ts` is the only file that names the Rapier packages as modules (a test scans the sources for it, and `size.test.ts` bundles with code splitting to show the entry holds no wasm).
- `usesPhysics(file, artboard?)` is true when the artboard or any prefab has a physics component; `loadSceneWithPhysics` calls it before loading anything. A load failure becomes a `physics/load-failed` diagnostic and a scene that runs without physics. The scene is returned after Rapier is loaded and attached, so `fixedUpdate` never runs before it.
- Playwright (`e2e/physics.spec.ts`, Chromium, Firefox, WebKit, Edge) watches the network: a scene without physics requests no Rapier chunk, one with physics requests it once, the deterministic build only when asked, and it runs on a page without `SharedArrayBuffer`.

### World sync (R2, R4)
- Rapier's frame is meters; the adapter converts at the boundary (`px / scale`, `m * scale`; default 16 px = 1 m, a power of two, so the common conversions are exact). The y axis is not flipped: Rapier simply gets gravity `+y`.
- A body's origin is its node's top-left corner. `BoxCollider` and `CapsuleCollider` offsets position the shape's top-left corner from there (integers), so a collider drawn on a sprite lines up with it. `CircleCollider` offsets are numbers (a radius-2 circle on a 5x5 sprite wants an offset of 0.5), measured to the circle's bounding box.
- Parts create their Rapier objects at the start of the next step (bodies, then colliders, then joints), so component order on a node does not matter. A collider belongs to the nearest `RigidBody` on its node or an ancestor; without one it sits on a fixed body of its own that follows its node.
- Per step: `flush` (create), `push` (edited fields, script moves of `node.x`, velocities, impulses, forces), `world.step` (`rate / 60` times), `pull` (positions and velocities into core's transform arrays), then events. A sleeping body is not read. Nodes keep Rapier's float position; the renderer rounds.
- Events come from `EventQueue.drainCollisionEvents` with a preallocated closure, are looked up in a handle map, and go to `scene.pushCollision` (core's pool). `Collision` gained `point` (R4.1) and `pushCollision` takes `px, py`. Enter events carry the manifold's normal and first contact point. Exit events and triggers have no contact: the normal is `(0, 0)`; the point of a trigger is the other node's position. A collider on a child node also notifies the body's node.
- Pooled prefabs: core "destroys" a pooled instance's components on every recycle, so `onDestroy` does not remove the Rapier objects of an instance that will be pooled; they are disabled, and `onEnable` resets and enables them. Spawning therefore allocates nothing. Parts of an instance that was freed instead (a part destroyed on its own) are swept every 64 steps.

### Components
- `velocity` is a view object: writing `x` or `y` marks the body, the next step writes the velocity into Rapier through a reusable raw vector, and the step's result is read back without marking it. `applyImpulse` is a velocity change in px/s (core's `PhysicsBody` says so), `applyForce` an acceleration in px/s² for the next step. Both are independent of mass. `teleport(x, y)` keeps the velocity. A velocity written on a kinematic body is stored but does not move it: its node does.
- Additions to the R3 field lists: `RigidBody.groundMask`, and on joints and colliders the fields below. `mask` and `groundMask` are lists of layer names; an empty list means all layers. `mass > 0` replaces the collider densities by one density that gives that total mass (distributed by area). Restitution combines with the **max** rule, so a gem with restitution 0.55 bounces on a floor with 0. A `CapsuleCollider` is `width x height`; a box wider than it is tall gets a circle that fits its height.
- Joints: `target` (a node, empty = the world), `anchorX/Y`, `targetAnchorX/Y` (px from each node's origin), `collideConnected`; `RevoluteJoint` adds `limit, minAngle, maxAngle` (degrees), `motorSpeed` (deg/s), `motorForce`; `PrismaticJoint` adds `axisX/Y, limit, minDistance, maxDistance` (px, this node along the axis from the target); `RopeJoint` adds `length` (0 = the distance when made). Changing an anchor, the target, `limit`, the axis or the length rebuilds that one joint; limits and the motor update in place. A joint whose node or target has no `RigidBody` reports `physics/joint-body` once.
- Rotating bodies (`lockRotation: false`) rotate around their centre of mass, and the node's position is the body origin; nodes have no rotation yet, so only `RigidBody.rotation` shows it.

### Grounded (R3.5)
The design read the body's contact pairs on demand. Rapier's `contactPair` and `contactPairsWith` allocate a wrapper per call, which is too much for something a script reads every frame. Instead each contact is classified once, when its start event arrives: if its normal (away from the other collider) points up more than 0.7, the other collider goes into the collider's `__under` list, and the stop event removes it. `grounded` is then a few comparisons: any collider in the list whose layer is in `groundMask`. A kinematic body reports its `KinematicMover`'s `grounded`.

### KinematicMover (R5.3)
`move(dx, dy)` carries the fraction, asks Rapier's `KinematicCharacterController` (skin of a quarter pixel) for the movement of the whole-pixel part, rounds the result to a pixel and moves the node and body. `snapToGround` is Rapier's. Rapier's own autostep and slope limit assume y points up (`setUp` reaches only part of them), so the mover does both itself: a step rises by `stepHeight`, moves forward at least `stepWidth`, drops back, and counts when it ends higher on something solid; a surface steeper than `maxSlope` that the movement tried to climb makes the move sideways-then-down instead. Even a zero move asks the world, which is what keeps `grounded` and the snap alive.

### Debug render (R6.1)
`debugRender(world, lines)` fills reusable `Float32Array` buffers with `x1, y1, x2, y2` segments in artboard px: solid colliders in `lines.solid`, sensors in `lines.dashed`, joints as a line between their anchors. It draws from the components' own shapes (Rapier's `debugRender` cannot tell sensors apart and returns meters), and does not allocate once the buffers have grown.

### Determinism (R6.2)
`physics { deterministic true }` loads `@dimforge/rapier2d-deterministic-compat`. Tests replay input logs for 10 000 steps on both builds, and a fixed scene has a fixed `stateHash` that the Node run and Chromium, Firefox, WebKit and Edge all produce.

### Allocation
Rapier's own bindings allocate in `World.step` (about 2.5 kB per step plus about 600 bytes per awake body) and for every position or velocity read (about 64 bytes), so a physics frame cannot be allocation-free. `alloc.test.ts` therefore checks Griddle's code where it can be: every phase of the tick (push with velocity writes, impulses, forces and field edits, flush, sweep, `grounded` reads, a pooled spawn and destroy cycle, measured against the same cycle with the adapter's lifecycle hooks switched off) allocates 0 bytes of its own; `pull` costs exactly Rapier's reads; a contact event costs about 500 bytes (Rapier's `contactPair`); and a whole frame equals Rapier's step plus those, within 3% (the frame test also writes every body's velocity each frame, which wakes bodies and changes what Rapier does, so its baseline cannot match to the byte). Position reads and velocity writes go through the wasm body set and a reusable `RawVector` when the build exposes them (feature-detected, with the public API as fallback). Functions that return doubles box them when they are not inlined, so hot code fills fields (`world.locate`) instead of returning numbers, and the velocity written to Rapier goes through a `Float64Array` (`world.lv`) because doubles passed as arguments or stored in a shared object-literal shape can be boxed. The reusable `{ x, y }` objects are instances of a class of their own (`Scratch2`), not object literals, because literals of that shape share one hidden class program-wide. A pooled spawn and destroy cycle is measured after a long warm-up and as a difference against the same cycle with the adapter's hooks off. The scene's own recycling used to allocate a few dozen bytes in every world after the first one in a process (a JIT effect in the engine core: the pooled reset boxed fractional field values; fixed in x-post-camera, see engine-components), so both numbers are now 0 B and the test asserts it.

### Budgets as measured
- Size: the code a shipped game imports (`size-entry.ts`: world, loader, `RigidBody`, `BoxCollider`, `CircleCollider`) is **5.9 kB min+gz** against 6 kB, wasm excluded. The capsule, the joints, `KinematicMover`, the debug overlay and the `.grd` helpers are separate files, reported with everything else at about 10.7 kB and left out of a game that does not use them.
- Step: 200 dynamic bodies, whole `scene.advance`, median frame: about 0.45 ms while piling up and 0.3 ms when all are awake and bouncing (budget 1 ms).

### Testing
`packages/physics/src/*.test.ts` run in the `unit` vitest project; `alloc.test.ts` and `physics-budget.test.ts` run in the `perf` project (one file at a time, after `unit`). `hud.test.ts` runs `examples/hud.grd` and its scripts on the real physics (`@griddle/physics` is aliased in the root vitest config; `@griddle/fx`, not built yet, is replaced by core's stand-ins). Property tests: resting stacks stay on their pixels for 10 000 steps, falling at up to 1 px/step never skips a row (both directions, sideways too), enter/exit events pair up for random scenes, `KinematicMover` always lands on whole pixels, serialize -> `.grd` -> parse -> deserialize is the identity for every physics schema, and settings -> `physics { }` -> settings is the identity.

### Deviations
- `.grd` gained the `physics { }` artboard block (above); `BUILTIN_SCHEMAS` gained the new fields and `CapsuleCollider`, the four joints and `KinematicMover`.
- `Collision.point` and `pushCollision(..., px, py)` were added to `@griddle/core`.
- `configure`, `stateHash` and `debugRender` are functions, not `PhysicsWorld` methods (size).
- `grounded`, the step and slope handling of `KinematicMover`, and pooled-prefab handling differ from the design text for the reasons above.
