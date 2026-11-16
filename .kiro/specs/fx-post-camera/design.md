# Design: Effects, Behaviours, Cameras & Post-processing

## Components (all `@field` based; defaults match `design/mockup.html`)
| Component | Fields (default) |
|---|---|
| HitFlash | color (r), frames (4), respectReducedMotion (true) |
| ParticleBurst | count (8), color (y), speed (40), life (0.5), gravity (150) |
| DamageTrail | color (r), hold (350), rate (45) |
| Lifetime | seconds (5), blinkLast (1) |
| SineMotion | speedX (-30), amplitude (3), frequency (2) |
| Camera | width (96), height (64), pixelSnap (true), background (k) |
| CameraFollow | target (node), deadzone (8), bounds (none) |
| CameraShake | amplitude (2), decay (10), respectReducedMotion (true) |
| Scanlines | strength (0.25) |
| DitherVignette | radius (0.7), softness (0.6) |
| PaletteLock | palette (artboard) |
| Outline | color (p) |

## Particles
A global pool per artboard: `Float32Array` x, y, vx, vy, life + `Uint8Array` palette index, capacity 2048 (grows by doubling, never shrinks). Particles render as instances in the same draw call as sprites.

## Post passes
Each post component implements `PostPass { glsl: string; cpu(buf: Uint32Array, w: number, h: number, palette: Uint32Array): void; uniforms(): Float32Array }`. The camera collects enabled passes in order and hands them to the backend.

## Flash guard
`FlashGuard` tracks the last flash start per node and per full-screen region. `HitFlash.play()` and blink timelines ask the guard. It refuses starts that would exceed 3 per second. Reduced motion is read once and kept up to date via the media query `change` event.

## Testing
- Property: for any call pattern of `HitFlash.play()`, flash starts per 1 s window ≤ 3.
- Property: DamageTrail never goes below the value, and reaches it within `hold + (Δ/rate)` seconds.
- Golden: each post pass matches pixel-for-pixel across backends on fixtures.
- Bench: 500 particles + 4 passes.
