# Design: Studio Support (core)

## Files (`packages/core/src`)
| File | Holds |
|---|---|
| `doc/model.ts` | `Doc.style`, `Doc.brand` and `Doc.assets`; `sampleDoc` defaults |
| `render/theme-vars.ts` | Corners from the style; brand overrides |
| `lang/util.ts` | Role check through `ctx.roles` (falls back to `ROLE`) |
| `doc/user.ts` | `env()` passes `roles` and `assets` |
| `doc/persist.ts` | Keeps style, brand and assets |
| `doc/edit.ts` | R2 operations |
| `doc/naming.ts` | `nameOf`, `iconOf`, `devIco`, `bpOf` |
| `cmd/suggest.ts` | `vocabFor`, `suggest`, `paint` |

## Notes
- **Themes:** `THEMES` stays frozen. A first edit copies the theme into `doc.brand[key]` with `structuredClone`. Adding or removing a role changes every theme in `brand`, copying them all first, as the reference does.
- **Active theme:** `activeTheme(doc)` returns `doc.brand[doc.theme] ?? THEMES[doc.theme] ?? THEMES.fern`. Use it everywhere a theme is read.
- **Bar overlay:** `paint` returns plain data. The studio escapes it and builds the HTML.
