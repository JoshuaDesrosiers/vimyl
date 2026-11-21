# Commands

Press `:` to open the command bar and run any of these.

Join commands with `|` and they run in order, stopping at the first one that fails: `:sel chip | add r-md`. Typing `/chip` is the same as `:sel chip`. `Tab` or `Shift-Tab` after a class line opens a child or sibling bar on the result. `:help` prints the key list.

| Command | What it does |
| --- | --- |
| `:sel` | Select every element with all these classes |
| `:sel chip \| add r-md` | Select, then pipe a command |
| `:add` | Add classes to the selection |
| `:rm` | Remove classes from the selection |
| `:set CART=3` | Set a data value |
| `:toggle SHEET` | Flip a true/false |
| `:inc CART` | Add 1 |
| `:data` | List data values |
| `:run` | Run the prototype |
| `:go Cart` | Jump to a screen |
| `:lo` | Lo-fi |
| `:hi` | Hi-fi |
| `:dark` | Dark brand colors |
| `:light` | Light brand colors |
| `:theme fern` | Brand: Fern |
| `:theme ember` | Brand: Ember |
| `:theme tide` | Brand: Tide |
| `:theme grape` | Brand: Grape |
| `:theme plain` | Plain: standard light |
| `:theme midnight` | Midnight: standard dark |
| `:theme mono` | Brand: Mono |
| `:theme paper` | Brand: Paper |
| `:theme neon` | Brand: Neon, dark |
| `:theme ocean` | Brand: Ocean |
| `:theme rose` | Brand: Rose |
| `:theme dusk` | Brand: Dusk, dark |
| `:play` | Replay motion |
| `:wrap row gap-3` | Wrap selection in a new box |
| `:dup` | Duplicate |
| `:del` | Delete |
| `:undo` | Undo |
| `:redo` | Redo |
| `:new mobile` | New mobile screen |
| `:new desktop` | New desktop screen |
| `:state hov` | Preview hover |
| `:fit` | Fit screens |
| `:w` | Save in this browser |
| `:e!` | Throw away changes and reload the sample |
| `:reg` | List recorded macros |
| `:help` | How the keys work |
| `:def hero-card col gap-4 p-6` | Make your own class |
| `:def @promo banner + @cards` | Make your own kit |
| `:mk hero-card` | Turn the selection's classes into one class (gm) |
| `:kit promo` | Save the selection as a kit (gK) |
| `:undef hero-card` | Remove one of yours |
| `:draw squiggle` | Draw a stroke and keep it as path-squiggle (gd) |
| `:path wave2 M0 50 C 30 0, 70 100, 100 50` | Type an SVG path |
| `:unpath squiggle` | Remove one of your paths |
| `:new tablet` | New tablet screen |
| `:new canvas` | New design canvas |
| `:new phone Checkout` | New phone screen with a name |
| `:size 390x844` | Resize this screen |
| `:size tablet` | Resize to a device |
| `:size h+400` | Make it taller |
| `:name Home` | Rename this screen |
| `:url myapp.com/home` | Set this screen's address bar |
| `:drop` | Delete this screen |
