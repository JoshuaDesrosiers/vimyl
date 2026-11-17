# Implementation Plan: Editor Artboard Manager

- [ ] 1. Project model: open tabs, active artboard, per-artboard view state, persistence
  - _Requirements: R1.2, R1.3_
- [ ] 2. Artboard ops with inverses: add, rename (reference rewrite), duplicate, remove (with reference handling), move, resize with anchors; property test
  - _Requirements: R2.1–R2.6, R3.2_
- [ ] 3. Artboards section (listbox, context menu, runtime thumbnails) and New Artboard dialog
  - _Requirements: R1.1, R2.1, R5.3_
- [ ] 4. Unified document tab strip (artboards + scripts + .grd source; tablist, close/reopen, dirty dot, Ctrl+Tab, Ctrl+P quick open); remove Code mode from the mode switch; double-click scripts/artboards to open tabs
  - _Requirements: R1.2, R1.4, R1b.1–R1b.4_
- [ ] 5. Switching: swap hierarchy, stage, inspector, dock and code highlight; keep per-artboard view state
  - _Requirements: R1.3, R5.1_
- [ ] 6. Artboard inspector: name, size, background, label, physics, default flag
  - _Requirements: R3.1_
- [ ] 7. Stage "Fit all" overview
  - _Requirements: R4.1_
- [ ] 8. Tests: unit, property, e2e keyboard journey, axe, switching budget
  - _Requirements: R5.1–R5.3_
