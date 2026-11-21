# Motion

Motion classes make elements arrive, loop, lift and load late, so a prototype feels alive.

Motion plays when a screen is shown in a run and when you add a motion class to an element. Run `:play` to replay the motion on the current screen. An element with `click-play` replays its screen's motion when tapped.

## Entrances

An entrance plays once, when the element appears.

| Class | What it does |
| --- | --- |
| `in-fade` | Fade in |
| `in-up` | Rise in |
| `in-down` | Drop in |
| `in-left` | Slide in from the left |
| `in-right` | Slide in from the right |
| `in-pop` | Pop in |
| `in-blur` | Come into focus |

```griddle
sheet in-up show*SHEET > "Pay with card" f-disp t-xl bold
```

An element with a condition plays its entrance each time the condition makes it appear.

## Timing and stagger

| Class | What it does |
| --- | --- |
| `dl-200` | Wait 200ms before the motion starts |
| `dur-800` | Take 800ms |
| `stg` | Stagger the entrances of this element's children, 70ms apart |

Put `stg` on the parent and `in-up` on each child. A gallery grid does this:

```griddle
g2 gap-3 stg > (cardy p-2.5 gap-2 in-up > img-1:1 r-xl + "Sketch 1" semi t-sm)*4
```

## Loops

A loop plays for as long as the element is shown: `loop-pulse`, `loop-float`, `loop-spin`, `loop-wiggle` and `loop-bounce`.

Loops take conditions like any class. A heart icon pulses only while the sketch is saved:

```griddle
ico-favorite fg-acc solid*SAVED loop-pulse*SAVED
```

## Lift and shrink

`lift` raises an element with a shadow, and `shrink` presses it down. Use them with a state variant so they react to the pointer:

```griddle
cardy hov:lift prs:shrink click-"Product"
```

## Drawing paths

A path is a stroke shape such as `path-wave` or `path-swoosh`. Add `draw` and the stroke draws itself on when it appears. Set the width with `sw-N` and the color with `stroke-`:

```griddle
path-swoosh w-[640px] h-[380px] sw-12 stroke-violet-500 at-150,140 draw
```

See [screens and style](./09-screens-and-style.md) for drawing your own paths.

## Lazy loading

`lazy` makes an element arrive late behind a grey shimmer skeleton, like a page that is still loading. `lazy-<ms>` sets the base wait in milliseconds, up to 10000. Plain `lazy` waits 350ms.

```griddle
col gap-1 p-2 r-lg lazy > "Studio Pen" + path-wave h-6 w-full sw-4
```

Lazy elements on one screen arrive one after another. Each waits a little longer than the one before it, with a small steady jitter, so the page fills in like a live site. The skeleton plays when the element's motion plays: when a screen is shown in a run, and on `:play`.

```griddle
(cardy lazy-1200 > img-1:1 + "Sketch")*3
```
