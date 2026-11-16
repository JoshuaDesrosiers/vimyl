# Implementation Plan: Accessibility Runtime

- [ ] 1. Create `packages/a11y`; `Accessible` component with fields
  - _Requirements: R1.1_
- [ ] 2. Mirror container, element factory per role, dirty-only positioning
  - _Requirements: R1.1, R1.4, R1.5_
- [ ] 3. Value binding for progressbar/slider; live regions with debounce
  - _Requirements: R1.2, R1.3_
- [ ] 4. Focus order, renderer focus ring, activation mapped to pointer inputs
  - _Requirements: R2.1, R2.2, R2.3_
- [ ] 5. FlashGuard + reduced-motion watcher shared with `@griddle/fx`
  - _Requirements: R3.1, R3.2, R3.3_
- [ ] 6. Settings store: remap, gameSpeed, highContrast palette generation, holdToToggle, pause on blur
  - _Requirements: R4.1, R4.2, R4.3_
- [ ] 7. Canvas role and label wiring
  - _Requirements: R5.1, R5.2_
- [ ] 8. Tests: FlashGuard property, unit tests, axe + keyboard Playwright journeys
  - _Requirements: R6.1, R6.2, R6.3_
