# Implementation Plan: Editor Painting & Palettes

- [ ] 1. Shared `mapAxis`/paint-target module in `@griddle/render`; inverse-mapping property test
  - _Requirements: R2.2_
- [ ] 2. Tools: pencil, eraser, fill, picker, line, rect, pixel selection, mirror; keyboard pixel cursor
  - _Requirements: R1.1–R1.3_
- [ ] 3. In-place painting for sprite / nine-slice / progress / prefab instances
  - _Requirements: R2.1–R2.5_
- [ ] 4. Strokes: coalesced events, Bresenham, per-frame atlas patch, one undo per stroke
  - _Requirements: R2.6, R6.1_
- [ ] 5. Floating source editor with frame chips, draggable/keyboard slice guides, stage space reservation
  - _Requirements: R3.1–R3.3_
- [ ] 6. Context palette, number-key picking, presets (LUT swap), palette editing + contrast warnings, remap tool
  - _Requirements: R4.1–R4.3_
- [ ] 7. Colorblind simulation preview pass
  - _Requirements: R4.4_
- [ ] 8. Import worker: PNG quantize, Aseprite (layers, tags, slices)
  - _Requirements: R5.1–R5.3_
- [ ] 9. Benchmarks: stroke latency, flood fill 256² ≤ 5 ms
  - _Requirements: R6.1, R6.2_
