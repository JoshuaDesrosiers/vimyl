# Implementation Plan: Demo Showcase (component proof of concept)

- [ ] 1. Vite multi-page setup; design tokens shared with the editor
  - _Requirements: R1.1–R1.4_
- [ ] 2. `examples/components.grd`: fit-to-text nine-slice button (hover/press/focus machine, click trigger), health bar with damage trail, toggle, badge
  - _Requirements: R2.1, R2.2_
- [ ] 3. Landing hero: components bound to page controls (label input resizes the button; hp slider and Hit; toggle; badges)
  - _Requirements: R1.1_
- [ ] 4. Re-skin row (palette presets, opacity/blend looks) and the source side-by-side with live editing
  - _Requirements: R1.2, R1.3_
- [ ] 5. Embed page: the button in React, as a web component, and as plain ESM
  - _Requirements: R1.4_
- [ ] 6. Accessibility: the button is a real button to assistive technology with its live label; keyboard operation; polite announcements
  - _Requirements: R2.2, R3.2_
- [ ] 7. Lighthouse CI + axe + Playwright (3 engines, Canvas2D forced)
  - _Requirements: R3.1–R3.3_
- [ ] 8. Static deploy config
  - _Requirements: R3.4_
