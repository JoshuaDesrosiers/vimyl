# Keys

Every key you can press in the editor, grouped by what it does.

Normal mode is the default: the keys act on the selected element. A key that opens the bar switches to a bar mode until you press `Enter` or `Esc`. Type a count first to repeat a key: `3dd` deletes three siblings and `5x` drops the last five classes.

## Move the selection

| Key | What it does |
| --- | --- |
| `h` or `Left` | Select the parent |
| `l` or `Right` | Select the first child |
| `j` or `Down` | Select the next sibling. On a screen root, the next screen |
| `k` or `Up` | Select the previous sibling. On a screen root, the previous screen |
| `Alt-j`, `Alt-k` or `J`, `K` | Move the element down or up among its siblings |
| `gg` | Select the first screen and center it |
| `n`, `N` | Step to the next or previous element of the multi-selection |
| `Esc` | Clear the multi-selection, or return the preview to idle |

## Add and edit

| Key | What it does |
| --- | --- |
| `i`, `a` or `Enter` | Edit the classes of the selection (edit bar) |
| `cc` | Clear the classes and edit (edit bar, empty) |
| `Tab` or `I` | Add a child inside the selection (child bar) |
| `o` or `Shift-Tab` | Add a sibling after the selection (sibling bar) |
| `O` | Add a sibling before the selection (before bar) |
| `x` | Drop the last class. `3x` drops three |
| `dd`, `Delete` or `Backspace` | Delete the selection and keep it for pasting. On a screen root, deletes the screen |
| `yy` | Copy the selection. `3yy` copies three siblings from here |
| `p` | Paste after the selection |
| `P` | Paste inside the selection |
| `Ctrl-d` | Duplicate the selection right after itself |
| `.` | Repeat the last change. `3.` repeats it on three siblings |

## Undo and redo

| Key | What it does |
| --- | --- |
| `u` or `Ctrl-z` | Undo |
| `Ctrl-r` or `Ctrl-Shift-z` | Redo |

## Select by class

| Key | What it does |
| --- | --- |
| `/chip` | Select every element that has the class `chip`, then press `Enter` |
| `/chip bg-pri` | Select elements that have all of these classes |
| `/in:Home chip` | Limit the search to the screen named Home |
| `/"Cart"` | Select elements whose text contains Cart |
| `/bg-*` | A trailing `*` matches by prefix |

The bar highlights the matches as you type. With several elements selected, `i` shows only the difference: type a class to add it to all of them, or `!class` to remove it from all of them. Use `n` and `N` to step through the matches.

## Macros

| Key | What it does |
| --- | --- |
| `qa` | Start recording into register `a`. Any letter `a` to `z` works |
| `q` | Stop recording |
| `@a` | Play register `a` |
| `@@` | Play the last register again |

A macro records your keys and the lines you commit in the bar. `:reg` lists what you have recorded. A macro can play another macro, to three levels deep.

## Go commands

| Key | What it does |
| --- | --- |
| `gr` | Run the prototype from the selected screen (`:run`) |
| `gm` | Open the bar with `:mk ` to turn the selection's classes into one class |
| `gK` | Open the bar with `:kit ` to save the selection as a kit |
| `gd` | Draw a stroke and keep it as a path (`:draw`) |

## View and look

| Key | What it does |
| --- | --- |
| `zz` | Center the selection |
| `zf` | Fit all screens in the window |
| `Ctrl-+`, `Ctrl--`, `Ctrl-0` | Zoom in, zoom out, fit |
| `Space` and drag | Pan the canvas |
| `\` | Switch between lo-fi and hi-fi |
| `?` | Jump to the class search |

## Bar modes

| Mode | How you get there | What Enter does |
| --- | --- | --- |
| Edit | `i`, `a`, `Enter`, `cc` | Replaces the classes. Text after a top-level `>` is built as children |
| Child | `Tab`, `I` | Builds the text as a child inside the selection |
| Sibling | `o`, `Shift-Tab` | Builds the text after the selection |
| Before | `O` | Builds the text before the selection |
| Command | `:` | Runs the line as a command. A vertical bar chains commands |
| Select | `/` | Selects every element with all these classes |

Inside the bar:

| Key | What it does |
| --- | --- |
| `Enter` | Finish |
| `Tab` | Finish, then open a child bar on the result |
| `Shift-Tab` | Finish, then open a sibling bar on the result |
| `Up`, `Down` | Move through the suggestions |
| `Esc` | Cancel |

The last element you add stays selected, so `Tab` chains: type a card, press `Tab`, type its title, press `Tab`, type its price.

## While the prototype runs

| Key | What it does |
| --- | --- |
| `Esc` | Stop the run and go back to editing |
| `Backspace` | Go back one screen |
| `r` | Restart the run from the screen it began on |

Elements with a `key-` class take these keys first. See [data and interactions](./06-data-and-interactions.md). The full list of `:` commands is in [commands](./10-commands.md).
