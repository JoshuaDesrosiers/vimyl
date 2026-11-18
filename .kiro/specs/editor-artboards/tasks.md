# Implementation Plan: Editor Artboard Manager

- [ ] 1. Project model: open tabs, active artboard, per-artboard view state, persistence
  - _Requirements: R1.2, R1.3_
- [ ] 2. Artboard ops with inverses: add, rename (reference rewrite), duplicate, remove (with reference handling), move, resize with anchors; property test
  - _Requirements: R2.1–R2.6, R3.2_
- [ ] 3. Artboards section (listbox, context menu, runtime thumbnails) and New Artboard dialog
  - _Requirements: R1.1, R2.1, R5.3_
- [x] 4. (done by owner) Unified document tab strip (artboards + scripts + .grd source; tablist, close/reopen, dirty dot, Ctrl+Tab, Ctrl+P quick open); remove Code mode from the mode switch; double-click scripts/artboards to open tabs
  - _Requirements: R1.2, R1.4, R1b.1–R1b.4_
- [x] 4b. (done by owner) IDE tab behaviors (R1c): preview vs pinned tabs, drag reorder, tab context menu, overflow scroll + list, MRU Ctrl+Tab switcher, Ctrl+Shift+T, persisted tab state, kind icons
  - Unit + e2e tests for preview replacement, pinning, close-others/right, reopen, MRU order

- [x] 4c. (done by owner) Drawing tabs (R1d): open sprite assets as drawing tabs with frame filmstrip; remove painting from the stage; paint tools disabled unless a drawing tab is focused; mini pixel editor moved to a "Quick edit" context-menu action (FloatingLayer) with "Open in tab"
  - Tests: tools aria-disabled outside drawing tabs, frame ops undoable, edits reflect on artboards, quick edit commits one undo step

- [ ] 5. Switching: swap hierarchy, stage, inspector, dock and code highlight; keep per-artboard view state
  - _Requirements: R1.3, R5.1_
- [ ] 6. Artboard inspector: name, size, background, label, physics, default flag
  - _Requirements: R3.1_
- [ ] 7. Stage "Fit all" overview
  - _Requirements: R4.1_
- [ ] 8. Tests: unit, property, e2e keyboard journey, axe, switching budget
  - _Requirements: R5.1–R5.3_
