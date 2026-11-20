# Design: Data & Prototype

## Files (`packages/core/src/data`)
| File | Holds |
|---|---|
| `actions.ts` | `applyAction`, `Action` parsing (`parseAction(str): Action \| null`) |
| `run.ts` | `RunState`, `startRun`, `screenBy`, `resolveTap`, `resolveSwipe`, `dataDiff`, `TRMAP`, `SENS` |

`cond.ts` already exists (spec 1).

## Types
```ts
export type Action =
  | { kind: "toggle" | "inc" | "dec" | "show" | "hide"; key: string }
  | { kind: "set"; key: string; value: string | number | boolean }
  | { kind: "back" } | { kind: "play" } | { kind: "go"; ref: string };
export interface RunState { screenId: string; history: string[]; data: Data; tr: string; replay: number }
export interface ActResult { run: RunState; log: string; ok: boolean }
type CompileOf = (id: string) => Pick<Compiled, "click" | "delay" | "tr" | "swipe" | "sens"> | null;
```

- `replay` counts up on `play` and on every navigation. The studio uses it to restart the entrance animations.
- `screenBy` takes `{ screens: { id: string; name: string }[] }`, so this spec doesn't depend on the document model of spec 3.
- `startRun` takes `doc: { screens, data }` and an optional `selScreenId`.
