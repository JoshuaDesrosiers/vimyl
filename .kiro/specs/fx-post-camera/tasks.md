# Implementation Plan: Effects, Behaviours, Cameras & Post-processing

- [ ] 1. Create `packages/fx`; `FlashGuard` + reduced-motion watcher
  - _Requirements: R5.1, R5.2_
- [ ] 2. HitFlash (solid tint, guarded)
  - _Requirements: R1.1_
- [ ] 3. Particle pool + ParticleBurst (instanced with sprites)
  - _Requirements: R1.2, R6.2_
- [ ] 4. DamageTrail on progress nodes
  - _Requirements: R1.3_
- [ ] 5. Lifetime + SineMotion
  - _Requirements: R2.1, R2.2_
- [ ] 6. Camera (multi-camera targets), CameraFollow, CameraShake
  - _Requirements: R3.1, R3.2, R3.3_
- [ ] 7. Post passes: Scanlines, DitherVignette, PaletteLock, Outline (GLSL + CPU)
  - _Requirements: R4.1, R4.2, R4.3, R4.4_
- [ ] 8. Property tests (flash rate, trail convergence) + golden post fixtures
  - _Requirements: R5.1, R1.3, R4.3_
- [ ] 9. Bench: 500 particles + 4 passes ≤ 0.3 ms
  - _Requirements: R6.1_
