---
inclusion: fileMatch
fileMatchPattern: ["packages/lang/**", "**/*.grd", "apps/editor/**"]
---

# Griddle Markup (.grd) Guidance

The source of truth for syntax is `.kiro/specs/grd-language/design.md`. Follow it exactly; if a change is needed, update the spec first.

- Readability beats terseness. A non-programmer artist should be able to read a `.grd` file.
- Sprites are drawn as character grids; every row must be exactly the declared width.
- Diagnostics must point at the exact line/column and suggest a fix ("row 3 is 11 chars, expected 12").
- The printer must emit canonical formatting (2-space indent, aligned palette entries) so files diff cleanly.
- Keep the grammar LL(1)-friendly — hand-written recursive descent parser, no parser generators.
