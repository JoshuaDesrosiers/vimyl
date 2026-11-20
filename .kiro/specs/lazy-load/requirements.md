# Requirements: Lazy Load

A `lazy` class makes an element arrive late behind a lo-fi skeleton. The skeleton is a grey shimmer block over the element's box. Lazy elements in one screen arrive one after another, with a little jitter, so a prototype feels like a live site that is still loading.

## R1 Token
1. The class language shall accept `lazy` and `lazy-<ms>`, for example `lazy-1200`. The `<ms>` part is the base wait, from 0 to 10000. Plain `lazy` uses a base wait of 350ms.
2. Compile shall record the base wait on the compiled result as `lazy: number | null`. It is null when the element has no lazy token.
3. `validate` shall report `lazy` and `lazy-<ms>` as valid, in the `motion` category. User pats may contain them.
4. The Motion group of the vocabulary table shall gain `["lazy","Load late behind a skeleton"]`. The same group shall gain `["lazy-1200","Load after 1.2s"]`.

## R2 Render
1. A lazy element shall always get `isolation:isolate`. When its base declarations set no `position`, it shall also get `position:relative`. This holds whether or not it is animating, so the layout never jumps.
2. When a lazy element is animating, the renderer shall add the class `lz`. It shall also set an inline custom property `--lz:<n>ms`. An element is animating when its id is in `animIds`, which is the same rule `in-*` uses.
3. The delay `n` is the base wait, plus `order × 160`, plus a jitter from 0 to 179:
   - `order` counts the animating lazy elements already rendered in the same `renderScreen` call, in document order, starting at 0. Keep the counter on `Acc`.
   - The jitter is a stable hash of the node id, modulo 180. The same id always gets the same delay.
4. While `lz` is set, the element's own `in-*` entrance shall be skipped, because the skeleton is its entrance. Its `loop-*` still runs.
5. If the element already has an inline `--stg` style, the renderer shall merge both into one `style` attribute.

## R3 Base CSS
1. `BASE_CSS` shall gain these rules:
   - `.dev .nd.lz::after`: an absolute overlay at `inset:0` with `z-index:99`, `border-radius:inherit` and `pointer-events:none`;
   - its background shall be a shimmer gradient in `var(--c-line)`, mixed toward `var(--c-card)`, sized 250% wide;
   - it shall run two animations together:
     - `glz-shim`, 1.1s, linear and infinite, which moves the background position;
     - `glz-out`, .35s, delayed by `var(--lz)`, filling forwards. It goes to `opacity:0;visibility:hidden`.
2. Under `prefers-reduced-motion:reduce`, `.dev .nd.lz::after` shall be `display:none`.

## R4 Samples
1. In `sampleDoc()` (the art app), add `lazy` to:
   - the three brush cards in the brush panel ("6B Pencil", "Studio Pen", "Soft Brush");
   - the three layer rows in the layers panel.
2. In `fernwayDoc()`, add `lazy` to each product card on its first screen.
3. Every sample token stays valid.
