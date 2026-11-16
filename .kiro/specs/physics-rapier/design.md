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
