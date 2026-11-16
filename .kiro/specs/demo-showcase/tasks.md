# Implementation Plan: Demo Showcase

- [ ] 1. Vite multi-page setup; design tokens shared with the editor
  - _Requirements: R1.1–R1.3_
- [ ] 2. Landing hero: HUD bound to page controls; palette re-skin row; source vs result
  - _Requirements: R1.1_
- [ ] 3. Play page: platformer from examples/hud.grd; restart flow
  - _Requirements: R1.2, R2.1_
- [ ] 4. Difficulty ramp field in Spawner.ts
  - _Requirements: R2.2_
- [ ] 5. `controls.grd` touch pad with Accessible buttons; gamepad mapping
  - _Requirements: R1.2_
- [ ] 6. Settings dialog wired to player.settings (remap, speed, reduced motion, high contrast)
  - _Requirements: R1.2, R3.2_
- [ ] 7. Embed page: React, web component, ESM
  - _Requirements: R1.3_
- [ ] 8. Lighthouse CI + axe + Playwright (3 engines, Canvas2D forced, touch emulation)
  - _Requirements: R3.1–R3.3_
- [ ] 9. Static deploy config + itch.io single-file build via export pipeline
  - _Requirements: R3.4_
