# Requirements: Pixel FX Components (Pixel Composer parity, as components)

## Introduction
[Pixel Composer](https://docs.pixel-composer.com/nodes) (MakhamDev) is a node-based, offline VFX compositor for pixel art with
several hundred nodes. Griddle does the same kinds of effects **live, in a runtime, as components**: every effect is a component
with `@field`s (so it shows in the inspector, animates on timelines, binds to view models, and is driven by state machines), and
scripts compose them through the component API. This spec brings Pixel Composer's effect vocabulary to Griddle, adapted to a
real-time, palette-indexed, whole-pixel renderer. It is the last spec of the roadmap (owner, 2026-11-17).

Not in scope: Pixel Composer's offline-only features (3D meshes, ray marching, file I/O nodes, armature rigging, tileset
authoring, simulation solvers that need many iterations per frame). Each is listed in the design with the reason.

## Requirements

### R1: The component model for effects
1. Every effect is a component on a node (`Glow { radius: 2 color: c }`) with schema `@field`s, a category (`Effects`,
   `Post-processing`, `Generators`, `Particles`, `Color`, `Warp`, `Light`) and an inspector section generated from the schema.
2. **Node effects** apply to the node's own pixels (and its subtree when `subtree: true`): the node is drawn into a small
   per-node offscreen surface (only when an effect needs it), the effect runs on it, the result is composited back with the
   node's opacity and blend mode. **Post effects** stay on the camera (existing `PostPass` stack).
3. **Order matters and is visible:** effects on a node run top to bottom in component order (move up/down in the inspector,
   as today); the result of one is the input of the next (a stack, Pixel Composer's node chain flattened).
4. Every numeric/color field is animatable (timeline tracks on component fields are added to the language: `node.Glow.radius`)
   and bindable (`bind` on a field: `Glow { radius: bind Player.charge * 3 }`).
5. Scripts drive effects through the same objects: `this.node.get(Glow)!.radius = 3`, `this.node.add(Dissolve, { t: 0 })`,
   `effect.enabled = false`, and listen to effect events (`Particles.onBurstEnd`, `Dissolve.onDone`).
6. Effects must keep the runtime's guarantees: whole pixels, palette-correct output (an effect that makes new colors snaps
   to the palette when `PaletteLock` is on), 0 B steady-state allocation, reduced-motion respected (animated effects freeze or
   slow per `player.settings.reducedMotion`), and a deterministic seed for anything random.

### R2: The catalog (Pixel Composer categories, mapped)
1. **Effect/Basic:** `Glow`, `Outline` (exists; add inner/outer, corners), `Shadow` (drop shadow, offset, color), `Bevel`,
   `Shine` (sweep, like the home button), `Blobify`, `Fluffify`, `Sdf` (distance field as a mask source).
2. **Post Processing** (camera): `Bloom`, `ChromaticAberration`, `Grain`, `Vignette`/`DitherVignette` (exists), `Scanlines`
   (exists), `Jpeg` (crunch), `Blend Edge`.
3. **Color:** `Colorize`, `PaletteShift` (cycle a palette range: water, fire, neon), `Posterize`, `BitReduce`, `Dither`
   (ordered/diffuse, 1-bit friendly), `ColorReplace`, `ColorRemove`, `Invert`, `Threshold`, `Levels`, `Hsv`, `ColorBlindPreview`
   (editor), `Lut`, `Gradient Map`.
4. **Warp:** `Wave`/`Displace` (by noise), `Twirl`, `Bend`, `Spherize`, `Polar`, `Mirror`, `Offset` (scrolling texture),
   `Skew`, `Refract` (through a normal map), `Liquefy`-lite (radial push), all with nearest-neighbor sampling (no smoothing).
5. **Light:** `Light2D` (point, line, spot; casts on sprites with optional normal maps), `ShadowCast`, `Emboss`, `Extrude2D`
   (sprite stacking depth), `Normal`/`NormalLight`.
6. **Pixel operations:** `PixelSort` (by luminance, direction, threshold), `Pixelate`/`Downscale`, `Shuffle`, `PixelCloud`,
   `Trail` (afterimage, exists as damage trail idea), `Interlaced`.
7. **Generators** (a node that draws instead of a sprite): `Noise` (value, perlin, simplex, cellular/voronoi, blue), `Gradient`
   (linear, radial, cosine), patterns (`Checker`, `Stripe`, `Grid`, `Hex`, `Dots`, `Zigzag`, `Weave`, `Maze`), `Sky`, `Caustic`,
   `Shape` (rect, ellipse, polygon, star, rounded; pixel-perfect rasterization), `Line`/`Ribbon` along a path, `Text` (exists).
8. **Particles:** `Particles` (exists as `ParticleBurst`; extend to continuous emitters, shapes, sprite/frames per particle,
   color/alpha over life, rotation, scale over life), `ParticleEffector` (wind, attract, repel, vortex, turbulence), collisions
   with physics bodies, sub-emitters on death, `Trail` per particle.
9. **MK Effects** (presets built from the above, one component each): `Rain`, `Snow`/`Flake`, `Sparkle`, `Fire`, `Smoke`,
   `Cloud`, `Saber`, `Blast`, `Flag`, `Grass`, `Parallax`, `Dialog` (typewriter text), `Glitch`, `Circuit`, `Wireframe`.
10. **Compose:** `Mask` (clip exists; add alpha mask from another node or a generator), `Repeat`/`Scatter` (instancing of a
    child), `Tile` (fill a box with a sprite), `NineSlice` (exists).

### R3: How effects interact (the graph, without a graph editor)
1. **Inputs from other nodes:** a field of type `node` lets an effect read another node's rendered pixels or values (a
   `Displace` reading a `Noise` node; a `Mask` using a `Shape`; a `Light2D` lighting the nodes under a group).
2. **Signals:** generators and simulations publish values others can bind to (`Noise.sample(x, y)`, `Particles.count`,
   `Light2D.intensity`), so one effect can drive another through bindings or scripts.
3. **Events:** effects emit scene events (`burstEnd`, `dissolveDone`, `loop`) that state machines can transition on
   (`when Burst.ended`) and scripts can listen to.
4. **Scripting:** a script component can write its own effect: `@effect class Ripple extends Effect { @field amp = 2; apply(src, dst) { ... } }`
   with a CPU path (typed arrays) and an optional GLSL path; the editor shows it like a built-in.

### R4: Editor
1. The Add component menu groups effects by the categories above, with a tiny live thumbnail per effect.
2. A node with effects shows an "fx" badge in the hierarchy; the inspector shows the stack with drag to reorder, enable
   toggles, and solo (show only this effect).
3. Effect fields have the custom slider/number controls, color pickers, curve and gradient editors (new primitives).
4. An "Effects" sample artboard per category in `examples/fx.grd`.

### R5: Quality
1. Each effect: a CPU reference and, where it matters for speed, a WebGL2 path; pixel-identical between backends (golden tests).
2. Budgets: an effect chain of 4 node effects on a 64x64 node ≤ 0.5 ms (desktop) on WebGL2, ≤ 2 ms on Canvas2D; effects are
   lazy chunks (a project pays only for the effects it uses; the entry budget does not grow).
3. axe and keyboard access for every new editor control; reduced motion honored.
