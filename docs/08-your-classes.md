# Your classes

You can add your own words to the language: classes that stand for several classes, kits that build whole components, and raw CSS classes.

Everything you make is saved with the document, shows up in the Classes panel, and works anywhere a built-in class does.

## Your own class

`:def` gives a name to a bundle of classes:

```
:def hero-card col gap-4 p-6 r-card bg-card
```

Now `hero-card` is a class. Type it, and the element gets all of those classes. A name starts with a lowercase letter and holds lowercase letters, digits and hyphens. It must not already be a class, and every class in the body must be valid. A class can use variants and other classes of yours.

The Sketchbook sample defines three this way:

| Class | Bundle |
| --- | --- |
| `atool` | `sz-9 r-lg mid hov:bg-white/10 on:bg-white/10 on:fg-violet-300` |
| `item` | `px-3 py-2 r-lg on:bg-violet-500 on:fg-white` |
| `layer` | `row vmid gap-3 p-2 r-xl bg-white/5 on:bg-violet-500/80` |

Two shortcuts make a class or a kit from what you have already built:

| Key or command | What it does |
| --- | --- |
| `gm` or `:mk hero-card` | Bundles the style classes of the selected element into one class. Content, click and data classes stay on the element. Every element that has all those classes switches to the new name |
| `gK` or `:kit promo` | Saves the selected element and everything inside it as a kit |

`:undef hero-card` removes a class or kit of yours.

## Your own kit

A kit is a tree expression with a name. Start the name with `@`:

```
:def @promo banner + @cards
```

Then use it like any built-in kit:

```griddle
screen > @navbar + @promo + @dock
```

A kit can use other kits. See [kits](./05-kits.md).

## The Raw tab

The Raw tab has four parts.

- **Class maker** lists your classes and kits, and has a field for new ones. Type `hero-card = col gap-4 p-6 r-card`, or start with `@` for a kit, as in `@promo = banner + @cards`.
- **This element** shows the CSS made by the selected element's classes. The Extra CSS box below it takes raw CSS for that one element only. Nesting works, as in `&:hover{ color:var(--c-acc) }`.
- **Your CSS** holds rules for the whole document. Every `.class` you write becomes a class you can type.
- **Everything** shows all of the generated CSS, with a Copy all button.

## CSS classes

Write a rule in Your CSS and its class name becomes a class:

```
.glow{ box-shadow:0 0 40px var(--c-pri) }
.tilt{ rotate:-2deg }
```

Type `glow tilt` on any element to use them. The Sketchbook sample's colour wheel is one:

```
.wheel{ background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red) }
```

```griddle
wheel sz-52 r-full self-c sh-lg b-4 b-zinc-900
```

Use the theme's colors with `var(--c-pri)`, `var(--c-ink)`, `var(--c-acc)` and the other roles, and its fonts with `var(--f-disp)` and `var(--f-body)`. Your rules win over built-in classes.

## Finding your classes

The Classes panel shows a Yours group first, once you have made something. It lists your classes, kits and CSS classes with what each one does. Click one to put it on the selection. Your own paths are in the Paths group. See [screens and style](./09-screens-and-style.md).
