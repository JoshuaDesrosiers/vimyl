# Getting started

Griddle is a keyboard-first prototyper: you click an element, type short classes, and get a clickable prototype without writing code.

Every element is built from small words called classes, such as `col gap-4 p-6 bg-card r-2xl`. You type them into one bar, and the screen updates as you type. A tree expression builds many elements in one line, and data classes make the result interactive.

## The three panes

- **Layers** (left) lists every screen and element as a tree. Click a row to select it. Drag a row to reorder it.
- **Canvas** (middle) holds your screens. Click an element to select it. Hold `Space` and drag to pan. Drag a screen's name to move it.
- **Classes, Style, Data and Raw** (right) are tabs. Classes lists every class with a short description. Style sets the look. Data shows the values the prototype reads. Raw holds your own CSS.

The bar at the bottom is where you type. It changes with what you are doing: editing classes, adding a child, or running a `:` command.

## Your first five minutes

The first time you open the editor it loads a sample: a drawing app called Sketchbook.

1. Click any element, or press `h j k l` to walk the tree. `l` goes to the first child, `h` to the parent, and `j` `k` move between siblings.
2. Press `Tab` to add a child inside the selection. The bar opens. Type some classes and a quoted text:

   ```griddle
   col gap-2 p-4 bg-card r-xl > "Brush" semi + "Size 12" t-xs fg-mute
   ```

3. Press `Enter` to finish. The new element is selected.
4. Press `i` to edit the classes of the selected element. Change `gap-2` to `gap-4`, then press `Enter`.
5. Type `:run` and press `Enter`, or press `g` then `r`, to play the prototype. Click things. `Esc` stops the run.

Add `click-"Cart"` to a button to make it jump to a screen called Cart, or `click-toggle-MENU` to flip a value. See [data and interactions](./06-data-and-interactions.md).

If something goes wrong, press `u` to undo. [The keys](./02-keys.md) lists everything you can press.

## Saving and starting over

- `:w` saves the document in this browser. It comes back the next time you open the editor.
- `:e!` throws away your changes and reloads the Sketchbook sample.

## Where next

- [The keys](./02-keys.md) for normal-mode keys and bar modes.
- [The class language](./03-class-language.md) for how classes and tree expressions work.
- [The class reference](./04-reference.md) for every class the Classes panel suggests.
- [Commands](./10-commands.md) for every `:` command.
