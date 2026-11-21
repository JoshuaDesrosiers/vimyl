# Data and interactions

A document keeps one flat map of data values, and classes read and write it, so a prototype can react to taps, swipes, timers and keys.

Run the prototype with `:run` or `gr` to try any of this. Taps, swipes and events only act while it runs.

## Data

Data is a list of named values. A key starts with a letter or underscore and holds letters, digits and underscores, like `CART` or `SHOW_TIP`. A value is `true`, `false`, a number or text.

The Data tab lists every key and its value. Edit a value there, add a key, or delete one. The same things work from the bar:

| Command | What it does |
| --- | --- |
| `:set CART=3` | Set a value |
| `:toggle SHEET` | Flip a true or false value |
| `:inc CART` | Add 1 (`:dec CART` takes 1 away) |
| `:data` | List all values |

The Sketchbook sample starts with `PANEL`, `GRID` and `PRESSURE`.

A value counts as true when it is `true`, a number other than 0, or text other than `""`, `false` and `0`. A key that does not exist is false.

## Conditions

Put `*` and a key after any class to make it depend on data.

| Class | What it does |
| --- | --- |
| `show*SHEET` | Shows the element only when `SHEET` is true |
| `hidden*HIDEDOCK` | Hides the element when `HIDEDOCK` is true |
| `hidden*!MENU` | Hides it when `MENU` is false. A `!` flips the test |
| `hidden*PANEL!=1` | Hides it unless `PANEL` is 1 |
| `show*CART>=1` | Shows it when `CART` is 1 or more |
| `on*TAB==2` | Gives it the on state when `TAB` is 2 |
| `bg-pri*SAVED` | Applies any other class only when the test holds |

The comparisons are `==`, `!=`, `>=`, `<=`, `>` and `<`. `show` and `hidden` control whether the element appears. `on` turns on the `on:` variants, such as `on:bg-pri`. Everything else, including `solid*SAVED` and `ml-auto*GRID`, applies only while the test holds.

## Showing data in text

Put a key in braces inside quoted text:

```griddle
"Your cart ({CART})" f-disp t-3xl bold
```

An unknown key stays as `{KEY}`. Add `type-NAME` to an element and its text edits itself into `NAME` while the prototype runs. See `type-KEY` under Events below.

## Click actions

Add `click-` and an action to any element. An element can have several, and they run in order.

| Class | What it does |
| --- | --- |
| `click-toggle-SAVED` | Flip a true or false value |
| `click-inc-CART` | Add 1 |
| `click-dec-CART` | Take 1 away |
| `click-set-TAB=2` | Set a value |
| `click-show-SHEET` | Set it to true |
| `click-hide-SHEET` | Set it to false |
| `click-"Cart"` | Go to the screen named Cart |
| `click-back` | Go back to the previous screen |
| `click-play` | Replay the motion on this screen |
| `click-delay-250` | Wait 250ms before the actions run |

A "Save" button adds one to a counter, waits, then jumps to the Gallery screen:

```griddle
btn grow ml-4 click-inc-SAVES click-"Gallery" click-delay-250 "Save"
```

A screen name that is a plain word can go without quotes: `click-Cart`.

## Swipes and transitions

`sl-`, `sr-`, `su-` and `sd-` mean swipe left, right, up and down. Each takes a screen or `back`:

```griddle
screen sr-back sl-"Gallery" > @navbar
```

A number sets the sensitivity: `sl-2` is stiff and `sl-5` is light. Without one, an element uses 3. A swipe needs a drag of about 150px at 1, 110 at 2, 70 at 3, 45 at 4 and 25 at 5.

Screens change with a transition. Put `tr-` on the element that triggers it: `tr-fade`, `tr-up`, `tr-down`, `tr-push`, `tr-back` or `tr-none`. A tap goes with `tr-push` unless you say otherwise. A swipe left pushes, right goes back, up slides up and down slides down.

```griddle
btn click-"Gallery" tr-fade "View gallery"
```

## Events

Event classes follow the same pattern as `click-`: the trigger, then an action. The action is any click action, including a screen name. Events only fire while the prototype runs.

| Class | When it fires |
| --- | --- |
| `focus-A` | The element gains focus |
| `focus-lost-A` | The element loses focus |
| `hover-A` | The pointer enters |
| `hover-lost-A` | The pointer leaves |
| `hold-A` | The pointer is held down for 500ms without moving |
| `dbl-A` | The element is double-tapped |
| `seen-A` | The element first scrolls into view |
| `after-<ms>-A` | `<ms>` after the element appears |
| `every-<ms>-A` | Every `<ms>` while the element is shown. The least is 100 |
| `key-<k>-A` | The key `<k>` is pressed |
| `type-KEY` | Binds the element's text to `KEY` |

An element with a `focus`, `focus-lost` or `key` event can take keyboard focus.

### focus and focus-lost

Show a hint while a search field is being used:

```griddle
field focus-set-EDIT=1 focus-lost-set-EDIT=0 > ico-search + "Search sketches" grow type-QUERY
```

### hover and hover-lost

Show a tooltip only while the pointer is on the icon:

```griddle
iconbtn hover-show-TIP hover-lost-hide-TIP > ico-info
```

### hold

Open a sheet after pressing and holding a card:

```griddle
cardy hold-show-SHEET > img-1:1 + "Sketch 1" semi
```

### dbl

Like a photo with a double tap:

```griddle
cardy dbl-toggle-SAVED > img-4:5 + (abs pin-tr p-3 > ico-favorite solid*SAVED fg-acc)
```

### seen

Count how many times a section has come into view:

```griddle
col gap-2 seen-inc-PAGE > "Popular" semi t-lg
```

`seen-` also fires for an element that is already visible when the screen opens, so it counts those as seen.

### after

Hide the "Sketch saved" toast 2.5 seconds after it shows:

```griddle
toast in-down show*TOAST after-2500-hide-TOAST > ico-check_circle solid fg-acc + "Sketch saved" med grow
```

### every

Advance a slide every three seconds:

```griddle
col every-3000-inc-SLIDE > "Slide {SLIDE}" f-disp t-2xl bold
```

### key

`<k>` is `enter`, `esc`, `space`, `tab`, `backspace`, `up`, `down`, `left`, `right`, a letter or a digit. The Sketchbook sample switches panels with keys:

```griddle
atool on*PANEL==1 click-set-PANEL=1 key-b-set-PANEL=1 > ico-brush
```

`key-esc` and `key-backspace` take over from the player keys. While an element on the screen has `key-esc`, pressing `Esc` runs its action and does not stop the run. `key-backspace` does the same for going back. Stop the run with the close button at the top of the player.

### type-KEY

`type-KEY` makes the element's text editable while the prototype runs. What the user types goes into `KEY` as text. The element's own text is the placeholder:

```griddle
field > ico-search + "Search sketches" grow type-QUERY
```

Show it somewhere else with `"Results for {QUERY}"`. Pressing `Enter` inside a bound field fires any `key-enter-` event, and `Esc` leaves the field.
