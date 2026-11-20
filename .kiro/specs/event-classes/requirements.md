# Requirements: Event Classes

`click-` and the swipes are the only triggers today. This spec adds more triggers that use the same action grammar after the prefix: `set-K=v`, `toggle-K`, `inc-K`, `dec-K`, `show-K`, `hide-K`, `back`, `play`, or a screen reference. A screen reference navigates using the element's `tr-*`. One element may carry many event tokens. The studio player wires the events. The core parses, validates and renders them.

## R1 Tokens
1. The class language shall accept these tokens. `A` is any action that `click-A` accepts, validated the same way.

   | Token | Fires when |
   |---|---|
   | `focus-A` | the element gains focus |
   | `focus-lost-A` | the element loses focus |
   | `hover-A` | the pointer enters the element |
   | `hover-lost-A` | the pointer leaves the element |
   | `hold-A` | the pointer is held down 500ms without moving |
   | `dbl-A` | the element is double-tapped |
   | `seen-A` | the element first scrolls into view |
   | `after-<ms>-A` | `<ms>` milliseconds after the element appears (once per appearance) |
   | `every-<ms>-A` | every `<ms>` milliseconds while the element is shown; `<ms>` is 100 or more |
   | `key-<k>-A` | key `<k>` is pressed while the element is shown |

   - `<k>` is one of `enter esc space tab backspace up down left right`, a single letter `a`–`z`, or a single digit `0`–`9`.
   - Match `focus-lost-` before `focus-`, and `hover-lost-` before `hover-`.
   - `blur-*` stays the filter class. Don't use it for events.
2. `type-<KEY>` shall bind the element's text to data key `<KEY>`. `<KEY>` uses the same pattern as data keys. In a run, the text becomes editable, and typing writes the string into `data[KEY]`.
3. Compile shall collect the event tokens into `Compiled.events: { on: EventOn; act: string; ms?: number; key?: string }[]`, in token order.
   - `EventOn` is `"focus" | "focuslost" | "hover" | "hoverlost" | "hold" | "dbl" | "seen" | "after" | "every" | "key"`.
   - `Compiled.bind` is `string | null`.
   - An invalid action or an invalid key makes the token invalid, just as `click-` does.
4. `validate` shall put all of these tokens in the `act` category.
5. The Interaction group of the vocabulary table shall gain one entry for each trigger, with a working example:
   - `focus-set-EDIT=1`, `focus-lost-set-EDIT=0`;
   - `hover-show-TIP`, `hover-lost-hide-TIP`;
   - `hold-"Menu"`, `dbl-toggle-SAVED`, `seen-inc-PAGE`;
   - `after-2000-"Home"`, `every-3000-inc-SLIDE`;
   - `key-enter-"Done"`, `type-NAME`.

## R2 Run helpers (`data/run.ts`)
1. `eventActions(c: Pick<Compiled,"events">, on: EventOn, key?: string): { actions: Action[]; ms: number }[]` shall return the parsed actions of the matching events, in order.
   - For `key`, only events whose key equals `key` match.
   - Each entry carries its `ms`, which is 0 when the event has none.
2. `keyName(k: string): string | null` shall map a `KeyboardEvent.key` to a name from R1.1:
   - `Enter` gives `enter`, `Escape` gives `esc`, `" "` gives `space`, and `Tab`/`Backspace` give `tab`/`backspace`;
   - `ArrowUp`, `ArrowDown`, `ArrowLeft` and `ArrowRight` give `up`, `down`, `left` and `right`;
   - a letter is lowercased, and a digit stays as it is;
   - anything else gives null.
3. `bindText(run, key, text): RunState` shall return a new run whose `data[key]` is the string `text`, unparsed. It shall not mutate its input.

## R3 Render (run only, when `opts.run` is set)
1. An element with any event, or with a bind, shall get class `ev`. One with `focus`, `focuslost` or `key` events shall get `tabindex="0"`.
2. A bound element's text content shall render as `<span class="bind" contenteditable="plaintext-only" spellcheck="false" data-bind="KEY" data-ph="PH">VALUE</span>`.
   - `PH` is the element's own interpolated text. Escape it.
   - `VALUE` is `data[KEY]` when it is a non-empty string, and empty otherwise. Escape it.
   - The bound element's other content, such as icons and children, renders as usual.
   - Outside a run, the element renders exactly as before.
3. `BASE_CSS` shall gain `.bind{outline:none;min-width:1ch;cursor:text;flex:1}` and `.bind:empty::before{content:attr(data-ph);opacity:.45}`.

## R4 Samples
1. **Fernway:**
   - the toast gains `after-2500-hide-TOAST`;
   - the Home search field's placeholder text element gains `type-QUERY`;
   - `sampleData` gains `QUERY: ""`;
   - the Home heading "Find your next plant" stays.
2. **Art app (`sampleDoc`):**
   - the brush tool gains `key-b-set-PANEL=1`;
   - the layers tool gains `key-l-set-PANEL=2`;
   - the color dot gains `key-c-set-PANEL=3`;
   - the settings tool gains `key-s-set-PANEL=4`;
   - the paper gains `key-0-set-PANEL=0`.
3. Every sample token stays valid.
