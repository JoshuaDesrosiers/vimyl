---
inclusion: always
---

# Product: Griddle

**Tagline:** Draw it, animate it, wire it, ship it. Pixel by pixel.

Griddle is an interactive-graphics IDE and engine **built for pixel art and small canvases**. It has Rive-class motion (artboards, timelines, state machines, data binding) and a Unity-style component system (scripts with serialized fields, prefabs, Rapier physics, effects, cameras, post-processing). Every pixel is a whole pixel. It is a pixel-art tool and an IDE at the same time. Output runs anywhere on the web, from a single animated HUD widget up to a full small game.

Visual and interaction reference: `design/mockup.html`. Quality bar: `quality-bar.md` (fast, everywhere, accessible).

## Problem
Pixel art is everywhere in games but awkward everywhere else:
- Vector motion tools blur pixels.
- Pixel editors stop at sprite sheets.
- Game engines are heavy for UI and web embeds.
Developers end up hand-writing animation, state logic, physics glue and data plumbing for every widget.

## Pillars
1. **Pixel-native editor.** Native-res artboards, integer zoom, palette-locked drawing, sprites with frames, in-place asset painting, palette presets.
2. **Scene hierarchy.** Node types: camera, rect, sprite, nine-slice, text, progress, group, bones.
3. **Components (Unity-style).** Any node or prefab holds an ordered list of components. Users write their own component classes in TypeScript. `@field` properties are serialized into `.grd` and edited in the inspector with typed controls.
4. **Built-in components:**
   - Physics (Rapier): RigidBody, BoxCollider, CircleCollider, joints.
   - Effects: HitFlash, ParticleBurst.
   - Behaviour: Lifetime, SineMotion.
   - Camera: Camera, CameraShake, CameraFollow.
   - Post-processing: Scanlines, DitherVignette, PaletteLock, Outline.
5. **Prefabs.** Reusable node templates with components, spawned at runtime into groups and pooled.
6. **Animation.** Frame-based timelines with hold keys.
7. **State machines.** `when` / `on` / `after end` transitions, Any state, first match wins.
8. **Data binding.** View models with typed props bound to node properties. Scripts change data, and visuals react.
9. **Readable source.** `.grd` holds sprites as text grids, nodes, components, prefabs, timelines and machines. Scripts are `.ts`. Everything is diffable and round-trips with the editor.
10. **Runtime.** WebGL2 with a Canvas2D fallback, native-res render, one integer upscale, tiny core, lazy physics, and an accessible DOM mirror for UI nodes.

## Signature behaviors (demo these)
- **Paint in place, re-skin instantly.** Paint over any sprite, nine-slice or fill on the artboard. Edits land on the source asset and update every instance.
- **Palette presets.** One click re-colors the scene (a palette LUT swap at runtime).
- **Damage trail bars (demo, built with a script).** The lost chunk turns red, holds, then shrinks. It is NOT a built-in component: `examples/scripts/DamageTrail.ts` drives `Player.trail`, which a second red progress node behind the hp bar is bound to — a showcase of scripts + data binding + nodes.
- **Components with fields.** Write `@field speed = 48`, see it in the inspector, tweak it while playing.
- **One file, widget or game.** The same `.grd` powers a HUD and a playable platformer with physics.

## Audience
Indie game devs (web, Tauri, Electron, itch.io), pixel artists selling interactive assets, and web devs who want pixel UI with real state.

## Out of scope
- **No in-app AI agent or chat panel.**
- No user profiles, avatars, accounts, invites or collaboration UI. It is a local-first tool.
- No Rive or Unity names, logos or branding in the product. "Rive-style" and "Unity-style" may appear in docs only.

## Hackathon context
Kiroween 2026, **Frankenstein** category. It stitches together a pixel editor, a Rive-style motion model, a Unity-style component engine, Rapier physics (Rust → wasm), a custom DSL, TypeScript scripting and React bindings. Submission deadline: Dec 4, 2026 2:00 pm PT. Implementation time is not a constraint: build everything completely and well.
