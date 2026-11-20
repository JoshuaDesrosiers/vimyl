# Design: Class Language

## Files (`packages/core/src`)
| File | Holds | Reference names |
|---|---|---|
| `lang/tables.ts` | Frozen tables, copied verbatim | `TS RAD SHD LH TRK FIX PAT KITS PATHS TWC TWSH TWPROP TWRX THEMES LOFI ROLE BP DEVS VOCAB` |
| `lang/lex.ts` | `lex(src): string[]` | `LEXRX`, `lex` |
| `lang/parse.ts` | `parse(tokens): Item[]` | `ast` |
| `lang/build.ts` | `build(src, env): Node[]` with budget, depth and kit cache | `inst`, `build`, `kitAst` |
| `lang/util.ts` | `util(tok, ctx)`, which returns a declaration map or null | `util`, `SP`, `SZ`, `SPP`, `SZP`, `RADP`, `radv`, `col`, `obj` |
| `lang/colors.ts` | `twColor(tok, lofi)` | `twColor` |
| `lang/compile.ts` | `applyTok`, `compile`, `newCompiled` | `applyTok`, `compile`, `newR`, `actOk`, `navOk` |
| `lang/validate.ts` | `valid`, `strip`, `catOf` | same names |
| `lang/lorem.ts` | `hash`, `lorem` | same names |
| `data/cond.ts` | `truthy`, `parseVal`, `evalCond(cond, data)`, `interp(text, data)` | same names |
| `ids.ts` | `makeIds(start = 1)`, which returns `{ next(): string, peek(): number }` | `nid` |
| `types.ts` | Shared types | — |

## Types
```ts
export type Dev = "mobile" | "tablet" | "desktop" | "canvas";
export type Data = Record<string, string | number | boolean>;
export interface PathDef { d: string; vb: string }
export interface Node { id: string; t: string[]; k: Node[]; css?: string }
export interface Env {                    // what the language needs to know about the document
  ids: { next(): string };
  kits: Record<string, string>;           // user kits (name → expression)
  user: ReadonlySet<string>;              // user class names (:def and raw-CSS classes)
  userPats: Record<string, string[]>;     // :def aliases, which expand like PAT
  paths: Record<string, PathDef>;
  screens: readonly { name: string }[];   // used by click-Screen / sl-Screen validation
}
export interface Ctx extends Env { dark: boolean; lofi: boolean; dev: Dev; w: number; data: Data; style: { round: number } }
export type Content =
  | { kind: "text"; text: string } | { kind: "lorem"; n: number; heading: boolean }
  | { kind: "img" } | { kind: "ico"; name: string } | { kind: "path"; d: string; vb: string };
export type Decls = Record<string, string>;
export interface Compiled {
  base: Decls; hov: Decls; prs: Decls; foc: Decls; on: Decls;
  content: Content | null; src?: string; anim: string | null; loop: string | null;
  stg: boolean; isOn: boolean; solid: boolean; grab: boolean; pdraw: boolean;
  click: string[]; delay: number; swipe: Partial<Record<"sl"|"sr"|"su"|"sd", string>>;
  sens: Partial<Record<"sl"|"sr"|"su"|"sd", number>>; tr: string | null;
  userClasses: string[]; unknown: string[];
}
```

## Notes
- **`:def` aliases.** User aliases live in `env.userPats`. They expand exactly like `PAT`, so `applyTok` checks `userPats` right after `PAT`.
- **Raw-CSS classes.** Class names that come from raw CSS are in `env.user` but not in `userPats`. They are only recorded in `userClasses`.
- **Fonts.** `f-[Caveat]` sets `font-family` to `'Caveat',var(--f-body)`. Loading the font is the studio's job. The compiled record exposes the font name in `fonts?: string[]`.
- **Data in compile.** `compile` reads data only through `evalCond(cond, ctx.data)`. No globals.
- **`at-X,Y`.** It is in the layout category, ahead of the other `catOf` rules.
- **Rendering constants.** `LOFISH` and the `SHD` strings are copied exactly. The renderer (spec 4) relies on the `var(--c-*)`, `--r-*`, `--pf`, `--ps`, `--sw`, `--dl` and `--dur` names.
