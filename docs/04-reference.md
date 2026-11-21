# Class reference

Every class group Griddle suggests, with what each example does.

The groups below match the Classes panel. The examples show one value of a family: `p-4` stands for every `p-N`, and `bg-sky-500` for every Tailwind color and shade. See [the class language](./03-class-language.md) for the rules behind them.

## Kits

| Class | Meaning |
| --- | --- |
| `@nav` | Responsive top nav: links from md |
| `@section` | Text and image, side by side from md |
| `@features` | 1, 2 or 3 columns by width |
| `@cards` | Product cards, 1 to 3 columns |
| `@navbar` | Top bar with menu, title and bag |
| `@dock` | Floating mobile dock with four tabs |
| `@search` | Search field with icons |
| `@chips` | Scrolling row of filter chips |
| `@card` | Product card: image, title, price, button |
| `@listrow` | Avatar, two lines and a chevron |
| `@hero` | Big headline, copy and two buttons |
| `@sheet` | Bottom sheet with a handle |
| `@toast` | Little message that drops in from the top |
| `@fab` | Floating action button |
| `@login` | Email, password and sign in |
| `@stats` | Three numbers in cards |
| `@empty` | Friendly empty state |
| `@tabs` | Segmented tabs |
| `@switch` | Toggle switch wired to ON |
| `@settings` | Settings rows with working switches |
| `@profile` | Avatar, name, stats and buttons |
| `@post` | Social post with image and actions |
| `@chat` | Chat bubbles and a message field |
| `@form` | Sign-up form with labels |
| `@modal` | Dialog over a dark veil |
| `@onboard` | Onboarding slide with page dots |
| `@media` | Music player card |
| `@steps` | Three-step progress |
| `@banner` | Gradient promo banner |
| `@gallery` | Grid of six images |
| `@table` | Table with header and rows |
| `@pricing` | Three pricing tiers |
| `@sidebar` | Desktop side navigation |
| `@kanban` | Three columns of cards |
| `@footer` | Desktop footer links |
| `@skel` | Wireframe skeleton block |

## Canvas

| Class | Meaning |
| --- | --- |
| `@canvas` | Design board: notes, palette, type, components |
| `@flow` | User flow: screens joined by lines |
| `board` | Free canvas; children place with at- |
| `at-40,80` | Place at x 40, y 80 (drag it on the canvas) |
| `note` | Sticky note |
| `frame` | Labelled card that floats |
| `sw` | Color swatch; add bg-pri |
| `dots` | Dotted grid background |
| `wire` | Dashed wireframe outline |
| `rot--3` | Tilt 3° left |
| `rot-2` | Tilt 2° right |
| `z-10` | Bring forward |

## Interaction

| Class | Meaning |
| --- | --- |
| `click-"Cart"` | Tap goes to a screen |
| `click-back` | Tap goes back |
| `click-delay-200` | Wait 200ms before the tap acts |
| `sl-"Product"` | Swipe left goes to a screen |
| `sr-back` | Swipe right goes back |
| `su-"Cart"` | Swipe up goes to a screen |
| `sl-2` | Swipe sensitivity, 1 stiff to 5 light |
| `click-toggle-SAVED` | Tap flips a true/false |
| `click-inc-CART` | Tap adds 1 |
| `click-dec-CART` | Tap takes 1 away |
| `click-set-TAB=2` | Tap sets a value |
| `click-show-SHEET` | Tap sets it true |
| `click-hide-SHEET` | Tap sets it false |
| `click-play` | Tap replays this screen's motion |
| `focus-set-EDIT=1` | Gaining focus sets a value |
| `focus-lost-set-EDIT=0` | Losing focus sets a value |
| `hover-show-TIP` | Pointer entering sets it true |
| `hover-lost-hide-TIP` | Pointer leaving sets it false |
| `hold-"Menu"` | Holding 500ms goes to a screen |
| `dbl-toggle-SAVED` | Double-tap flips a true/false |
| `seen-inc-PAGE` | First scroll into view adds 1 |
| `after-2000-"Home"` | Acts 2000ms after it appears |
| `every-3000-inc-SLIDE` | Acts every 3000ms while shown |
| `key-enter-"Done"` | A key press acts |
| `type-NAME` | Text edits write to data |
| `tr-fade` | Fade to the next screen |
| `tr-up` | Next screen slides up |
| `tr-none` | Cut with no transition |

## Data & logic

| Class | Meaning |
| --- | --- |
| `hidden` | Always hidden |
| `hidden*SHOWDOCK` | Hidden while SHOWDOCK is true |
| `hidden*!HIDEDOCK` | Hidden while HIDEDOCK is false |
| `show*SCORE>=20` | Only shown when SCORE is 20 or more |
| `on*TAB==2` | On state when TAB is 2 |
| `solid*SAVED` | Any class can take a condition |
| `"Hi {NAME}"` | Put a value in text |

## Patterns

| Class | Meaning |
| --- | --- |
| `mobdock` | Floats at the bottom, over the content |
| `topbar` | Sticks to the top, blurred |
| `btn` | Filled pill button |
| `ghost` | Outlined button |
| `chip` | Small filter pill; add on to select |
| `pill` | Tiny label tag |
| `cardy` | Raised card |
| `glass` | Frosted see-through surface |
| `sheet` | Bottom sheet |
| `scrim` | Dark veil over the screen |
| `toast` | Message bar at the top |
| `fab` | Round floating button |
| `field` | Input look |
| `ava` | Round avatar image |
| `iconbtn` | Round icon button |
| `tab` | Dock tab; add on for the current one |
| `stack` | Column with a gap |
| `strip` | Row that scrolls sideways |
| `hero` | Roomy column for a big intro |
| `hr` | Divider line |
| `bubble` | Chat bubble from them |
| `me` | Chat bubble from you |

## Content

| Class | Meaning |
| --- | --- |
| `"Hello"` | Your own text |
| `lip7` | Lorem ipsum, 7 words |
| `lip24` | Lorem paragraph, 24 words |
| `lih3` | Lorem headline, 3 words |
| `img` | Image placeholder, 4:3 |
| `img-16:9` | Image in any ratio |
| `img-1:1` | Square image |
| `src-photo` | Your uploaded image (Style › Images) |
| `src-"https://…"` | Image from the web |
| `ico-favorite` | Material icon by name |
| `solid` | Filled icon |

## Layout

| Class | Meaning |
| --- | --- |
| `row` | Children side by side |
| `col` | Children stacked |
| `mid` | Center both ways |
| `vmid` | Center vertically in a row |
| `btw` | Push children apart |
| `grow` | Take the leftover space |
| `nosh` | Never shrink |
| `wrap` | Wrap onto new lines |
| `g2` | Two-column grid |
| `g3` | Three-column grid |
| `abs` | Take out of the flow |
| `rel` | Anchor for abs children |
| `stick` | Stick to the top |
| `inset` | Cover the parent |
| `pin-b` | Pin to the bottom |
| `pin-x` | Stretch left to right |
| `pin-tr` | Pin to the top right |
| `clip` | Hide overflow |
| `scroll-x` | Scroll sideways |
| `self-c` | Center just this one |
| `g1` | One-column grid |
| `g4` | Four-column grid |
| `md:hide` | Hide from 768px up |
| `hide md:row` | Show only from 768px up |

## Spacing & size

| Class | Meaning |
| --- | --- |
| `p-4` | Padding 16px (4px steps) |
| `px-5` | Padding left and right |
| `py-3` | Padding top and bottom |
| `m-2` | Margin 8px |
| `mt-auto` | Push to the bottom |
| `gap-3` | Space between children |
| `w-full` | Full width |
| `w-1/2` | Half width |
| `h-40` | Height 160px |
| `sz-10` | Width and height 40px |
| `r-xl` | Round corners 16px |
| `r-full` | Fully round |
| `rt-3xl` | Round the top corners |
| `b` | 1px border |
| `bb` | Bottom border only |
| `b-2` | 2px border |
| `r-btn` | Brand button corners |
| `r-card` | Brand card corners |
| `r-field` | Brand input corners |

## Type

| Class | Meaning |
| --- | --- |
| `t-sm` | 14px |
| `t-xl` | 20px |
| `t-3xl` | 30px |
| `semi` | Weight 600 |
| `bold` | Weight 700 |
| `f-disp` | Brand display font |
| `f-btn` | Brand button font |
| `f-mono` | Monospace |
| `f-[Space_Grotesk]` | Any Google Font |
| `up` | Uppercase |
| `trk-wide` | Letter spacing |
| `lh-tight` | Tight lines |
| `t-c` | Center text |
| `clamp2` | Cut after two lines |
| `trunc` | One line with … |

## Color & surface

| Class | Meaning |
| --- | --- |
| `bg-pri` | Primary brand color |
| `bg-acc` | Accent color |
| `bg-card` | Card surface |
| `bg-sur` | Page surface |
| `fg-mute` | Quiet text |
| `fg-onpri` | Text on primary |
| `bg-pri/10` | Any color at 10% |
| `bg-grad` | Primary to accent gradient |
| `b-line` | Border in the line color |
| `sh` | Soft shadow |
| `sh-xl` | Deep shadow |
| `op-60` | 60% opacity |
| `blur-bg` | Blur what's behind |

## Tailwind colors

| Class | Meaning |
| --- | --- |
| `bg-slate-500` | Slate, shades 50 to 950 |
| `bg-gray-500` | Gray, shades 50 to 950 |
| `bg-zinc-500` | Zinc, shades 50 to 950 |
| `bg-neutral-500` | Neutral, shades 50 to 950 |
| `bg-stone-500` | Stone, shades 50 to 950 |
| `bg-red-500` | Red, shades 50 to 950 |
| `bg-orange-500` | Orange, shades 50 to 950 |
| `bg-amber-500` | Amber, shades 50 to 950 |
| `bg-yellow-500` | Yellow, shades 50 to 950 |
| `bg-lime-500` | Lime, shades 50 to 950 |
| `bg-green-500` | Green, shades 50 to 950 |
| `bg-emerald-500` | Emerald, shades 50 to 950 |
| `bg-teal-500` | Teal, shades 50 to 950 |
| `bg-cyan-500` | Cyan, shades 50 to 950 |
| `bg-sky-500` | Sky, shades 50 to 950 |
| `bg-blue-500` | Blue, shades 50 to 950 |
| `bg-indigo-500` | Indigo, shades 50 to 950 |
| `bg-violet-500` | Violet, shades 50 to 950 |
| `bg-purple-500` | Purple, shades 50 to 950 |
| `bg-fuchsia-500` | Fuchsia, shades 50 to 950 |
| `bg-pink-500` | Pink, shades 50 to 950 |
| `bg-rose-500` | Rose, shades 50 to 950 |
| `text-slate-600` | Text color (fg- works too) |
| `border-zinc-200` | Border color (b- works too) |
| `bg-sky-500/20` | Any shade at 20% |
| `hov:bg-indigo-600` | On hover |
| `bg-white` | White |
| `bg-black` | Black |
| `bg-transparent` | See-through |
| `fg-current` | Same as the text color |

## Motion

| Class | Meaning |
| --- | --- |
| `in-up` | Rise in when it appears |
| `in-fade` | Fade in |
| `in-pop` | Pop in |
| `in-left` | Slide in from the left |
| `stg` | Stagger the children's entrances |
| `lazy` | Load late behind a skeleton |
| `lazy-1200` | Load after 1.2s |
| `dl-200` | Wait 200ms |
| `dur-800` | Take 800ms |
| `loop-float` | Float forever |
| `loop-pulse` | Pulse forever |
| `loop-spin` | Spin forever |
| `lift` | Raise with a shadow |
| `shrink` | Press down |

## States & variants

| Class | Meaning |
| --- | --- |
| `hov:lift` | When hovered |
| `prs:shrink` | When pressed |
| `on` | Turn the on state on |
| `on:bg-pri` | When on (selected, current) |
| `foc:b-pri` | When focused |
| `dark:bg-card` | Only in dark brand |
| `lo:hide` | Only in lo-fi |
| `hi:sh-lg` | Only in hi-fi |
| `mob:px-5` | Only on mobile screens |
| `desk:g3` | Only on desktop screens |
| `sm:g2` | From 640px wide |
| `md:row` | From 768px wide |
| `lg:px-16` | From 1024px wide |
| `xl:g4` | From 1280px wide |
| `2xl:maxw-[1200px]` | From 1536px wide |
| `tab:px-8` | Only on tablet screens |
