# Implementation Plan: Effects, Behaviours, Cameras & Post-processing

- [x] 1. Create `packages/fx`; `FlashGuard` + reduced-motion watcher
  - _Requirements: R5.1, R5.2_
- [x] 2. HitFlash (solid tint, guarded)
  - _Requirements: R1.1_
- [x] 3. Particle pool + ParticleBurst (instanced with sprites)
  - _Requirements: R1.2, R6.2_
- [x] 4. ~~DamageTrail on progress nodes~~ (removed: now the demo script `examples/scripts/DamageTrail.ts`, see design notes)
  - _Requirements: R1.3_
- [x] 5. Lifetime + SineMotion
  - _Requirements: R2.1, R2.2_
- [x] 6. Camera (multi-camera targets), CameraFollow, CameraShake
  - _Requirements: R3.1, R3.2, R3.3_
- [x] 7. Post passes: Scanlines, DitherVignette, PaletteLock, Outline (components over the render package's GLSL + CPU passes)
  - _Requirements: R4.1, R4.2, R4.3, R4.4_
- [x] 8. Property tests (flash rate) + golden post fixtures (Node hashes, and WebGL2 against Canvas2D in the browsers)
  - _Requirements: R5.1, R1.3, R4.3_
- [x] 9. Bench: 500 particles + 4 passes <= 0.3 ms
  - _Requirements: R6.1_

