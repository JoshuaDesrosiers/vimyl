# Vimyl: Kiroween 2026 submission

**Category:** Frankenstein
**Live:** https://vyml-type.web.app · **Docs:** https://vyml-type.web.app/docs · **Code:** https://github.com/JoshuaDesrosiers/vimyl
**Tagline:** Design by typing. Vim, meet design.

## Inspiration

Prototyping tools assume a mouse: drag a rectangle, open a panel, nudge a number. But many of the people who build interfaces already think in text. They write Tailwind classes, they expand Emmet abbreviations, and some live in Vim. We wanted a prototyper that moves at the speed of thought, where you see a screen in your head and type it into existence.

Kiroween's Frankenstein category gave us the excuse to dig up four tools that never belonged together and stitch them into one creature:
- **Vim's** modal keys;
- **Tailwind's** utility classes;
- **Emmet's** tree abbreviations;
- **HyperCard's** cards that react to data.

## What it does

Vimyl is a keystroke-first UI prototyper:

- **Click and type.** Select any element and type short classes: `col gap-4 p-6 bg-zinc-900 r-2xl hov:lift`. The canvas previews every keystroke, and Enter commits.
- **Grow screens in one line.** `row > (atool > ico-brush) + (atool > ico-layers)` builds a toolbar, and `*4` repeats. `Tab` adds inside, `o` adds after and `h` steps out, as in Vim. There are Before / After / Inside buttons too.
- **Make it work.** `click-set-PANEL=2` on a button and `hidden*PANEL!=2` on a panel give you a working toolbar. Clicks and swipes navigate between screens with transitions. `{NAME}` shows data in text.
- **Event classes.** `hover-`, `focus-lost-`, `hold-`, `dbl-`, `seen-`, `after-2000-`, `every-3000-` and `key-b-` can trigger any action. `type-NAME` turns text into a live input.
- **Make it feel alive.** Elements pop and stagger in, and paths draw themselves. `lazy` gives an element a shimmering placeholder, then loads it in after the others, so a prototype feels like a real site loading.
- **Your own words.** `:def atool sz-9 r-lg mid …` creates a class, and any `.class` written in the Raw CSS tab becomes one too.
- **Press `:run`.** The player lets you click through the prototype with its data, the same way a user would.

It ships with a full drawing-app sample, built entirely from classes, and with docs that are built in and searchable.

## How we built it

We built Vimyl with **Kiro, spec by spec**:

1. We started from a working single-file mockup as a behaviour reference.
2. We wrote **6 steering files**. They cover product, tech, structure, a class-language reference, the build roadmap, and a credit budget that keeps Kiro from over-testing.
3. We wrote **12 specs**, each with EARS requirements, a design and tasks.
4. Kiro ran headless through **kiro-cli** on each spec. Every run was followed by a review, one test-and-typecheck pass, and a commit. Fixes went back to Kiro as follow-up prompts.

The architecture made this work:
- **A pure TypeScript core** (`@vimyl/core`). Every edit is `state → { state, logs, effects }`, with no DOM, so Kiro could build and test each spec on its own. It has 112 tests.
- **A thin studio** (Vite + vanilla TypeScript) renders the core's HTML and CSS and handles its effects. Claude Code orchestrated the kiro-cli runs and wrote most of the studio UI on top of Kiro's core.
- **Deployment:** Firebase Hosting. **Docs:** Markdown that Kiro generated from the real vocabulary tables.

## Challenges we ran into

- **The pivot.** We started as a grid-based pixel editor. Halfway through, we rebuilt it as a keystroke prototyper with new steering and specs. Having specs made that survivable.
- **Previewing while typing.** Every keystroke previews the edit, but nothing is committed until Enter. Undo, macros and repeat (`.`) all had to respect that boundary.
- **Prototypes in the editor.** The editor canvas and the player render the same element ids with different data, so their styles leaked into each other until we scoped each one.
- **Re-renders vs. animation.** A data change re-renders the screen, which re-triggered every entrance animation. Now only elements a change actually reveals animate in.
- **Events vs. re-renders.** Re-rendering replaced the node under the pointer, which broke hover-lost, double taps and focus. We track all three by element id instead.
- **Keeping Kiro on budget.** Early runs spent credits on tests nobody asked for, so a `credits.md` steering file now limits each run to the tests its tasks name.

## Accomplishments that we're proud of

- A full drawing-app prototype, with toolbars, hidden panels, working settings switches and a colour wheel, built entirely by typing classes.
- A class language that reads like a sentence: `atool on*PANEL==1 click-set-PANEL=1 key-b-set-PANEL=1 > ico-brush`.
- 12 specs built by Kiro, a 112-test pure core, and docs generated from the real code tables.
- `lazy`: one word that makes a prototype feel like a live site.

## What we learned

- **Specs are worth it.** Writing short EARS requirements and a task list first meant Kiro's output matched what we wanted on the first pass far more often. They also meant we could pivot without losing our footing.
- **Steering files work as memory.** A one-page class-language reference and a credit budget changed every run that followed.
- **A pure core suits agents.** When every operation is a function from state to state, an agent can build and verify it without a browser.
- **Text is a great UI.** Once your hands learn `Tab`, `o` and `h`, you build faster than you could drag.

## What's next for Vimyl

- Export a prototype as a standalone site or as real Tailwind/React code.
- Real-time collaboration on one document.
- More starter kits: dashboards, onboarding flows, mobile apps.
- Import from a screenshot or a sketch, turning it into classes you can edit.
- A Vim-style plugin system for your own commands and kits.

## How the project meets the Kiro requirement

| Kiro product | Used? | What it does in Vimyl |
|---|---|---|
| **Specs** | Yes, 12 | Every feature of the core began as a spec in `.kiro/specs/<name>/`, with EARS `requirements.md`, `design.md` and `tasks.md`. Kiro implemented each one and ticked its tasks. The specs cover: the class language, the data/prototype engine, document commands, the HTML renderer, studio support, the editor, the drawing-app sample, `lazy`, event classes, layer reordering, screen URLs and the docs. |
| **Steering** | Yes, 6 files | `.kiro/steering/` is loaded on every run (`inclusion: always`). It covers the product, the tech stack, the folder structure, the class-language reference, the roadmap and build order, and `credits.md`, a budget that limits tests to the ones each task names. |
| **kiro-cli (Kiro's terminal agent)** | Yes | Each spec was run headless: `kiro-cli chat --no-interactive --trust-all-tools --model claude-sonnet-5.5 "Implement the spec .kiro/specs/<name>"`. Kiro wrote the code and its tests, ran `pnpm test` and `pnpm typecheck` once, and set the spec's roadmap status. Follow-up fixes were sent as short kiro-cli prompts. |
| **Agent hooks** | Earlier version only | The pre-pivot grid editor had six hooks: test-on-save, spec-sync, a11y-check, perf-budget, component-schema and a validator. They were removed when the project pivoted, to keep runs cheap, and they remain in the git history. |
| **Property-based testing** | No, on purpose | `credits.md` turns it off. Kiro writes only the example tests each `tasks.md` lists: 112 in the core. |
| **Custom agents, MCP, powers** | No | Not needed. The core is pure TypeScript with no external services. |

**Kiro paired with Claude Code.** Claude Code acted as the orchestrator:
- It wrote each spec, launched kiro-cli on it, reviewed the diff and committed.
- It built the studio UI on top of the core Kiro produced.

Splitting the work this way kept each agent's context small:
- Kiro saw only the steering files and one spec at a time, and grepped the reference instead of reading it whole.
- Claude Code kept the big picture.

## Built with

TypeScript · Vite · Vitest · pnpm · Kiro (kiro-cli, specs, steering) · Claude Code · Firebase Hosting · Playwright (demo recording) · Material Symbols · Google Fonts
