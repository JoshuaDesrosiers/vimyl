# Requirements: Data & Prototype

This spec is the pure logic behind `:run`: data actions, screen navigation, swipes and the run history. The DOM (pointer events, timers, transitions) stays in the studio. The studio calls these functions.

Reference: `design/reference/griddle-type.js`. Grep for `function act(`, `goTo`, `goBack`, `runProto`, `TRMAP`, `SENS`, `screenBy` and the `pStage.addEventListener("pointerup"` handler.

## R1 Actions
1. `applyAction(action, run, doc)` shall return a new run state and a log line. It shall not mutate its inputs.
2. **Data actions:**
   - `toggle-K` flips the truthiness of K;
   - `inc-K` and `dec-K` add or subtract 1, treating a missing value as 0;
   - `show-K` sets K to true and `hide-K` sets it to false;
   - `set-K=v` sets K to `parseVal(v)`.
3. **Navigation:**
   - `back` pops the history;
   - `play` replays the current screen with no transition;
   - any other action is a screen reference. It pushes the current screen to the history and navigates with the element's `tr`, or `push` when it has none.
4. WHEN a screen reference matches no screen, the system shall return the run state unchanged, with the error log `No screen called <name>`.

## R2 Screen lookup
1. `screenBy(doc, ref)` shall find a screen. It tries, in order:
   - the exact name, with quotes stripped;
   - a case-insensitive name match;
   - a slug match, as in the reference `slug`.

## R3 Taps and swipes
1. `resolveTap(chain, compileOf)` takes the element ids from the tapped element up to the root. It shall return the first element with click actions as `{ id, actions, delay, tr }`, or null.
2. `resolveSwipe(chain, compileOf, dx, dy)` shall work out the direction:
   - the larger axis wins: `sl` or `sr` horizontally, `su` or `sd` vertically;
   - nothing counts when the distance is 12 or less.
3. `resolveSwipe` shall then find the first element in the chain with a swipe for that direction. It returns that swipe only when the distance reaches the threshold: `SENS[sens || 3]`, where `SENS = [0, 150, 110, 70, 45, 25]`.
4. A swipe's transition shall be the element's `tr`, or `TRMAP[dir]` when it has none (`sl` push, `sr` back, `su` up, `sd` down).

## R4 Run state
1. `startRun(doc, screenId?)` shall return `{ screenId, history: [], tr: "fade" }`.
   - The start screen is the given screen, otherwise the selected node's screen, otherwise the first screen.
2. The run state shall keep `data` separately, so `:run` can be reset. `startRun` copies `doc.data`.
3. `dataDiff(prev, next)` shall return the keys whose values changed. The studio uses it to flash those keys in the run bar.
