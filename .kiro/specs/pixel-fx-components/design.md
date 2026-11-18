# Design: Pixel FX Components

## Source
The catalog follows the Pixel Composer node index (docs.pixel-composer.com/nodes) and the MakhamDev devlog (particles,
particle effectors, MKFX presets, 2D light, pixel sort, extrude). Categories map as follows:

| Pixel Composer | Griddle | Notes |
|---|---|---|
| Filter / Effect / Basic, Post Processing | node effects + camera post passes | per-node offscreen only when needed |
| Filter / Color / * | `Color` effects | palette-aware: output snaps to the palette when `PaletteLock` is on |
| Filter / Warp, Transform / Warp | `Warp` effects | nearest sampling, whole-pixel offsets |
| Filter / Effect / Light, 3D / 2D Operation / Normal | `Light` effects | normal maps are optional sprites |
| Filter / Effect / Pixel Operation, Animation | `Pixel` effects | Trail keeps N previous frames in a ring |
| Generate / Noise, Pattern, Gradient, Drawer | generator nodes (`generate` node form) | drawn into the atlas region of the node, cached until a field changes |
| Generate / Simulation / Particle, pSystem, effectors | `Particles`, `ParticleEffector` | extends `@griddle/fx` particles |
| Generate / MK Effect | preset components | compositions of the above |
| Compose / Blend, Composite, Mask | node blend modes (done), `clip` (done), `Mask` | |
| Transform / 9Slice, Tile, Repeat, Scatter | nine-slice (done), `Tile`, `Repeat`, `Scatter` | |
| 3D, Ray marching, Armature, IO, Tileset, solvers (FLIP, smoke, rigid groups, reaction diffusion) | out of scope | offline or too heavy for a per-frame UI runtime; `Extrude2D` and `SpriteStack` cover the pixel-art 3D look |

## Runtime architecture
- `@griddle/fx` gains an `Effect` base (`apply(src: Surface, dst: Surface, ctx)` CPU; optional `glsl` body) and a node-effect
  pass in `SceneRenderer`: a node whose components include effects is drawn into a pooled offscreen surface sized to its
  bounds plus each effect's `margin()` (a glow grows the surface), the stack runs, and the result is drawn back as one quad.
  WebGL2 uses framebuffer ping-pong (as post passes do); Canvas2D uses the existing `Uint32Array` pass functions.
- Generators are nodes (`generate noise_bg: Noise at 0,0 size 64x64 { Noise { scale: 8 } }`) whose pixels live in a dynamic
  atlas region, regenerated only when a field changes or the generator is animated (`time` field).
- Fields: `number`, `color` (palette char), `gradient` (list of palette chars), `curve`, `node` (a reference), `vec`.
- Language: `node.Component.field` timeline tracks and `field: bind <expr>` in component blocks.
- Events: effects call `scene.emit(name)` and machines get `when <node>.<Component>.<event>`.

## Scripting
`Effect` is a public class in `@griddle/engine`. A script effect's `apply` runs on the CPU path with typed arrays (0 B per frame:
surfaces are pooled). A `static glsl = "..."` string opts into the GPU path; the editor validates it with the WebGL2 compiler and
shows errors in Problems.

## Order of work
1. Effect base, offscreen node pass, field types, `node.Component.field` tracks and field binds.
2. Basic effects (Glow, Shadow, Outline++, Shine, Bevel) and Color (Colorize, PaletteShift, Posterize, Dither, Replace, Invert, Threshold, Levels).
3. Warp and Pixel ops; Trail.
4. Generators (noise family, gradients, patterns, shapes).
5. Particles 2 and effectors; events into machines.
6. Light2D + normal maps, ShadowCast, Extrude2D.
7. MK presets and `examples/fx.grd`; editor thumbnails, badges, solo.
