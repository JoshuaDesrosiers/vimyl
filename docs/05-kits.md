# Kits

Kits are whole components that you drop in with one word, such as `@navbar` or `@pricing`.

Type a kit as a token in any tree expression. It builds its elements in place, and any extra classes on the same item go onto the kit's root.

```griddle
screen > @navbar + (col gap-5 px-5 > "Hello {NAME}" t-sm + @cards) ^ @dock
```

## Built-in kits

| Kit | What it builds |
| --- | --- |
| `@navbar` | Top bar with menu, title and bag |
| `@search` | Search field with icons |
| `@chips` | Scrolling row of filter chips |
| `@dock` | Floating mobile dock with four tabs |
| `@card` | Product card: image, title, price, button |
| `@listrow` | Avatar, two lines and a chevron |
| `@hero` | Big headline, copy and two buttons |
| `@sheet` | Bottom sheet with a handle |
| `@toast` | Little message that drops in from the top |
| `@fab` | Floating action button |
| `@login` | Email, password and sign in |
| `@stats` | Three numbers in cards |
| `@empty` | Friendly empty state |
| `@canvas` | Design board: notes, palette, type, components |
| `@flow` | User flow: screens joined by lines |
| `@skel` | Wireframe skeleton block |
| `@tabs` | Segmented tabs |
| `@switch` | Toggle switch wired to ON |
| `@settings` | Settings rows with working switches |
| `@profile` | Avatar, name, stats and buttons |
| `@pricing` | Three pricing tiers |
| `@form` | Sign-up form with labels |
| `@post` | Social post with image and actions |
| `@chat` | Chat bubbles and a message field |
| `@modal` | Dialog over a dark veil |
| `@sidebar` | Desktop side navigation |
| `@table` | Table with header and rows |
| `@onboard` | Onboarding slide with page dots |
| `@media` | Music player card |
| `@steps` | Three-step progress |
| `@banner` | Gradient promo banner |
| `@kanban` | Three columns of cards |
| `@gallery` | Grid of six images |
| `@footer` | Desktop footer links |
| `@nav` | Responsive top nav: links from md |
| `@section` | Text and image, side by side from md |
| `@features` | 1, 2 or 3 columns by width |
| `@cards` | Product cards, 1 to 3 columns |

## Make your own

`:def @name expression` saves a tree expression as a kit. Your kit works like a built-in one, and it can use other kits.

```
:def @promo banner + @cards
```

`:undef promo` removes it. To turn the selected element into a kit, press `gK` or run `:kit promo`. Your kits show in the Classes panel under "Yours". See [your classes](./08-your-classes.md).
