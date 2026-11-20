# Tasks: Event Classes

- [x] 1. Types, compile, validate and table entries.
  - _R1_
- [x] 2. Run helpers `eventActions`, `keyName` and `bindText`, exported.
  - _R2_
- [x] 3. Render: the `ev` class, `tabindex`, the bind span, and the CSS.
  - _R3_
- [x] 4. Samples.
  - _R4_
- [x] 5. Tests, added to the existing files, nothing more:
  - one validate row each for `focus-lost-set-A=1`, `after-2000-"Home"` (or any sample screen), `every-50-inc-A`, which is invalid, `key-enter-back`, `key-f13-back`, which is invalid, and `type-NAME`;
  - compile `key-b-set-PANEL=1 hover-show-TIP` gives two events;
  - `keyName` for `Escape`, `ArrowLeft`, `K` and `F5`;
  - a run render of a `type-NAME` element contains `data-bind="NAME"`, while an editor render doesn't.
  - Then run the tests and `pnpm typecheck` once.
