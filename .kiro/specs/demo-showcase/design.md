# Design: Demo Showcase (component proof of concept)

## Structure
```
apps/demo/
  index.html      landing: live components bound to page controls, re-skin row, source vs result
  embed.html      the button in React / <griddle-player> / ESM side by side
  src/            small vanilla TS + one React island for embed.html
examples/components.grd   button, health bar, toggle, badge
```
- Vite multi-page build. Each page loads only the runtime chunks it needs; no physics on any page.

## The button
```
viewmodel Button {
  label: text = "Continue"
  pressed: trigger
}
artboard ButtonDemo 160x24 {
  nineslice button: btn at 0,0 size fit pad=6,3 {
    text label align center color=w bind Button.label
    Accessible { role: button, label: "{Button.label}" }
  }
}
machine Button_Look { ... hover / press / focus states swap the nine-slice sprite ... }
```
- `size fit pad=X,Y` (implemented by the owner in `@griddle/lang`/`core`/`render`): the renderer lays the button out each frame from its visible
  text children, plus padding and the nine-slice border. A page binding `player.set("Button.label", input.value)` resizes it at once.
- The player element's own CSS size follows the artboard; the page reserves the artboard box, so the component never shifts the layout.

## Testing
Lighthouse CI on built pages; Playwright journeys (type a label, the button's measured width changes; keyboard activate fires the trigger; Canvas2D forced); axe.
