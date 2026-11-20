# Design: Document & Commands

## Files (`packages/core/src`)
| File | Holds |
|---|---|
| `doc/model.ts` | `Doc`, `Screen`, `EditorState`, `newState(doc)`, `sampleDoc()`, `find`, `walk`, `clone`, `reid` |
| `doc/history.ts` | `pushUndo`, `undo`, `redo` (cap 80) |
| `doc/tree.ts` | `insert`, `wrap`, `dupN`, `delN`, `yank`, `paste`, `dropLast`, `move`, `nav`, `applyDiff` |
| `doc/screens.ts` | `devFor`, `newScreen`, `placeScreens`, `normScreens`, `resizeScreen`, `moveScreen`, `dropScreen`, `screenOf` |
| `doc/select.ts` | `matchSel`, `targets` (multi or sel) |
| `doc/user.ts` | `defUser`, `undefUser`, `mk`, `kitFrom`, `scopeCSS`, `serNode`, `env(state)` |
| `doc/paths.ts` | `rdp`, `smoothD`, `pathFromPoints` |
| `doc/persist.ts` | `serialize`, `deserialize` |
| `cmd/bar.ts` | `commitBar`, `topSplit`, `splitDiff` |
| `cmd/commands.ts` | `runPipeline`, `runCmd`, `CMDS` (help list) |
| `cmd/keys.ts` | `normalKey`, macro record and replay |

## Result shape
```ts
export type Effect =
  | { kind: "fit" } | { kind: "center" } | { kind: "play" } | { kind: "save" }
  | { kind: "run"; screenId: string | null } | { kind: "draw"; name: string }
  | { kind: "openBar"; mode: "edit" | "child" | "sib" | "before" | "cmd"; seed?: string }
  | { kind: "focusCheat" };
export interface Log { text: string; tone: "ok" | "err" | "info" }
export interface Step { state: EditorState; logs: Log[]; effects: Effect[]; ok: boolean }
```
- Every operation returns a `Step`. Old states are never mutated. Use `structuredClone` for the snapshots that go onto the undo stack.
- `EditorState.doc.uid` feeds `makeIds`, so ids keep counting up across saves.
- **Theme names:** `:theme x` checks against `THEMES`. The plain, midnight, mono, paper, neon, ocean, rose and dusk themes are already in `THEMES` (spec 1).
- **Raw CSS:** `user.css` is the raw CSS text. `scopeCSS` is called whenever an env is built, so its class set always comes from the text. No global `UCLS`.
- **Macros:** a macro is a list of `{ key }` and `{ commit: { mode, text } }` steps. Replaying feeds them back through `normalKey` and `commitBar`.
