# Design: Art-App Sample & Empty Documents

- `doc/model.ts`: `sampleDoc()` (art app) and `fernwayDoc()` (old sample). Build the expression with `makeScreen` so ids come from the document counter.
- Empty documents: `defaultSel` returns null; `ensureSel` in the bar does nothing when there are no screens, and the bar commit fails with a log instead.
- Keep `newState()` defaulting to `sampleDoc()`.
