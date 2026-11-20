---
inclusion: always
---

# Credit Budget: Build, Don't Over-Test

Kiro credits are limited. Spend them on working code.

## Testing
- Write **only the tests named in `tasks.md`**. They are example-based Vitest tests, a handful per module.
  - No property-based tests, no benchmarks, no Playwright, no snapshot files.
- Run tests with `pnpm vitest run packages/core` (or the one file you touched).
  - Run them **once at the end of each top-level task**, not after every edit.
- Run `pnpm typecheck` once, at the end of each spec.
- If a test fails twice for the same reason, check the reference behaviour. Then fix the code or the test, whichever is wrong, and move on. Don't loop.

## Reading
- Don't read `design/griddle-type.html` or `design/reference/griddle-type.js` in full. Grep for the function or table you need and read only those lines.
- Don't re-read files you just wrote.

## Scope
- Do only the current spec's tasks. No extra features, refactors of finished specs, or docs beyond doc comments.
- Mark each task `[x]` in `tasks.md` as you finish it.
- When the spec is done, update its row in `roadmap.md` and stop.
