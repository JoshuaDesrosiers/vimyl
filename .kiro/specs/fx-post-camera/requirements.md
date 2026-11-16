# Requirements: Effects, Behaviours, Cameras & Post-processing

## Introduction
`@griddle/fx` provides the built-in components that give scenes game feel: effects (HitFlash, ParticleBurst, DamageTrail), behaviours (Lifetime, SineMotion), cameras (Camera, CameraShake, CameraFollow) and post-processing (Scanlines, DitherVignette, PaletteLock, Outline). All of them are ordinary `@field` components, and all respect the accessibility rules in `quality-bar.md`.

## Requirements

### R1: Effects
1. `HitFlash { color, frames }` SHALL tint the node's sprite solid in a palette color for `frames` (max 10) frames when `play()` is called. Repeated calls within 334 ms SHALL NOT start a new flash (≤ 3 flashes/s).
2. `ParticleBurst { count, color, speed, life, gravity }` SHALL emit 1×1 palette-colored particles from a pooled buffer when `play()` is called. Particles SHALL render at whole pixels.
3. `DamageTrail { color, hold, rate }` on a progress node SHALL show the lost segment in `color`, hold for `hold` ms, then shrink toward the value at `rate` units/s. Increases SHALL snap the trail to the value.

### R2: Behaviours
1. `Lifetime { seconds, blinkLast }` SHALL destroy its node after `seconds`. It blinks during the last `blinkLast` seconds at ≤ 4 Hz, with no blink under reduced motion.
2. `SineMotion { speedX, amplitude, frequency }` SHALL move a node horizontally at `speedX` px/s with a vertical sine offset.

### R3: Cameras
1. `Camera { width, height, pixelSnap, background }` SHALL define the view rectangle. Multiple cameras SHALL be supported (render targets for picture-in-picture or minimaps).
2. `CameraFollow { target, deadzone, bounds }` SHALL follow a node with a pixel deadzone and optional world bounds, moving in whole pixels.
3. `CameraShake { amplitude, decay }` SHALL apply integer random offsets that decay linearly. `kick(strength?)` SHALL trigger it. Under `prefers-reduced-motion` it SHALL be disabled unless `respectReducedMotion` is false.

### R4: Post-processing
1. Post components on a camera SHALL run at native resolution in component order.
2. Built-ins:
   - `Scanlines { strength }`: darkens odd rows.
   - `DitherVignette { radius, softness }`: ordered-dither (Bayer 4×4) fade to the palette's darkest color.
   - `PaletteLock { palette }`: quantizes to `artboard` or a named palette.
   - `Outline { color }`: 1px outline around non-background pixels.
3. Each post component SHALL have a WebGL2 shader and a Canvas2D CPU path with identical output.
4. Disabling a post component SHALL remove its pass without recompiling others.

### R5: Accessibility guards
1. The runtime SHALL clamp any effect that would flash a region more than 3 times per second.
2. Reduced motion SHALL disable shake, blinking and strobing by default for all fx components (`respectReducedMotion: true` default field).

### R6: Performance
1. 500 live particles + 4 post passes SHALL add ≤ 0.3 ms per frame on desktop.
2. Effects SHALL allocate nothing in steady state (pools for particles and flashes).
