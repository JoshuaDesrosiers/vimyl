# How Kiro built Vimyl

Vimyl was built spec by spec with Kiro. Everything Kiro read lives in [`.kiro/`](.kiro): 6 steering files and 12 specs, each with `requirements.md` (EARS), `design.md` and `tasks.md`.

## Steering: the rules every run starts with

| File | What it tells Kiro |
|---|---|
| [`product.md`](.kiro/steering/product.md) | What Vimyl is, who it's for, and the reference mockup it must match |
| [`tech.md`](.kiro/steering/tech.md) | pnpm monorepo, TypeScript strict, pure core with no DOM, Vitest |
| [`structure.md`](.kiro/steering/structure.md) | Where each module goes |
| [`language.md`](.kiro/steering/language.md) | The class-language quick reference: token families, variants, tree syntax, actions and events |
| [`roadmap.md`](.kiro/steering/roadmap.md) | The order to build the specs in, and each spec's status |
| [`credits.md`](.kiro/steering/credits.md) | A budget: write only the tests a task names, grep the reference instead of reading it whole, no property tests or benchmarks |

`credits.md` came out of experience. Early runs spent credits on tests nobody asked for. With the steering file in place, every later spec came back with only the tests its `tasks.md` listed.

## Specs: what Kiro built

| # | Spec | Built |
|---|---|---|
| 1 | [`class-language`](.kiro/specs/class-language) | Lexer, tree expressions (`>`, `+`, `( )`, `*N`), vocabulary tables, compile to CSS, validate, categories, Tailwind colours, themes, lorem |
| 2 | [`data-prototype`](.kiro/specs/data-prototype) | Conditions (`show*K`, `hidden*K!=1`, `bg-x*K`), `{interp}`, click and swipe actions, transitions, run state |
| 3 | [`document-commands`](.kiro/specs/document-commands) | Document model, tree edits, undo, selectors, every `:` command, normal-mode keys, user classes, raw CSS, save and load |
| 4 | [`html-render`](.kiro/specs/html-render) | Screen to HTML and CSS strings, theme variables, device chrome, path SVGs, motion |
| 5 | [`studio-support`](.kiro/specs/studio-support) | Style, brand and assets in the document; the panels' edit operations; drawn paths; naming, suggestions and bar highlighting |
| 6 | [`studio-editor`](.kiro/specs/studio-editor) | The editor UI on top of the core |
| 7 | [`art-sample-empty`](.kiro/specs/art-sample-empty) | The drawing-app sample, a settings panel, documents with zero screens |
| 8 | [`lazy-load`](.kiro/specs/lazy-load) | The `lazy` class: shimmer placeholder, staggered arrival |
| 9 | [`event-classes`](.kiro/specs/event-classes) | `focus-`, `focus-lost-`, `hover-`, `hold-`, `dbl-`, `seen-`, `after-`, `every-`, `key-` and `type-` |
| 10 | [`layer-reorder`](.kiro/specs/layer-reorder) | `moveNode`, for dragging layers |
| 11 | [`screen-url`](.kiro/specs/screen-url) | A per-screen address bar and `:url` |
| 12 | [`docs`](.kiro/specs/docs) | The user docs in [`docs/`](docs), generated from the real vocabulary and command tables |

Each feature after the first five followed the same loop:

1. Write a small spec (requirements, design, tasks).
2. Add a row to `roadmap.md`.
3. Run Kiro on it.
4. Review the diff.
5. Run `pnpm test` and `pnpm typecheck` once.
6. Check the ticked tasks against what was built.
7. Commit.

When something was off, the fix went back to Kiro as a short follow-up prompt instead of being patched by hand.

## How the runs worked

Kiro ran headless through **kiro-cli**:

```sh
kiro-cli chat --no-interactive --trust-all-tools --trust-workspace \
  --model claude-sonnet-5.5 "Implement the spec .kiro/specs/<name> …"
```

Two things made the specs work well for an agent:

- **A reference oracle.** The project started from a working single-file mockup, [`design/griddle-type.html`](design/griddle-type.html). The specs point Kiro at the function names in its script to grep, so behaviour was ported faithfully, not reinvented.
- **A pure core.** Every operation is `state → { state, logs, effects }`. So each spec could be built and tested on its own, with no browser involved.

The core is about 4,700 lines of TypeScript with 112 tests.

## What wasn't Kiro

- **Orchestration and the frontend.** The kiro-cli runs were driven from Claude Code, which also wrote:
  - most of the `apps/studio` editor UI on top of Kiro's core (spec 6);
  - the player's event wiring;
  - the docs page;
  - the demo-recording scripts.
- **Hooks.** An earlier version of the project, a grid-based pixel editor, used agent hooks for validation and test-on-save. They were removed when the project pivoted to the keystroke prototyper, to keep runs cheap.

## Timeline

- **2026-11-16:** scaffold, first specs.
- **2026-11-19:** pivot from a grid editor to the keystroke prototyper. New steering and specs 1–6.
- **2026-11-20 to 21:** samples, lazy load, event classes, layer drag, screen URLs, docs.
- **2026-12-04:** submission.
