# Requirements: Screen URL

The desktop address bar is hard-coded to `fernway.shop`. Each screen shall own its address, so the user can set it, and so each sample shows an address that fits it.

## R1 Model
1. `Screen` shall gain an optional `url?: string`.
2. `serialize` and `deserialize` shall keep it. Old saves without it still load.

## R2 Render
1. `chrome(screen)` shall show `screen.url`, escaped, in the desktop address bar.
2. When `url` is missing or empty, it shall show `yoursite.com/<slug of the screen name>`. A screen named "Home" shows `yoursite.com`, with no path.
3. The `<span>` shall carry `data-url` with the screen id, so the studio can find it.

## R3 Edit
1. `setUrl(state, screenId, url): Step` in `doc/edit.ts` shall set the url after trimming it. An empty string removes it.
   - It pushes one undo entry.
   - An unknown screen fails with an error log.
   - Export it.
2. The command `:url <text>` shall set the url of the selection's screen.
   - `:url` with no text clears it.
   - It logs `url <text>`, or `url cleared`.
   - With no screens, it errors in the same way as `:name`.
   - Add it to the commands help list next to `:name`: `[":url myapp.com/home", "Set this screen's address bar"]`.

## R4 Samples
1. The art app's Studio screen shall get `url: "sketchbook.app/gallery"`.
2. Every Fernway desktop screen shall get `url: "fernway.shop"`, if Fernway has any desktop screen.
