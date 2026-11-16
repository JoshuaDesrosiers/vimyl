---
inclusion: fileMatch
fileMatchPattern: ["packages/render/**", "packages/runtime/**", "packages/fx/**", "packages/react/**", "apps/**"]
---

# Pixel Rendering Rules

These rules are non-negotiable. Blurry or uneven pixels are a bug.

- Render every artboard at **native resolution** into an offscreen target, then do one nearest-neighbor blit at an **integer scale in device pixels**: `scale = max(1, floor(min(availW*dpr / w, availH*dpr / h)))`. The backing store equals CSS size × `devicePixelRatio` (fractional DPR included).
- WebGL2: `NEAREST` filtering on all textures, no mipmaps, `CLAMP_TO_EDGE`. Canvas2D: `imageSmoothingEnabled = false` after every resize or context reset. CSS: `image-rendering: pixelated` on output canvases.
- Sprites are **palette-indexed** (R8 index + palette LUT). Palette swaps and `PaletteLock` operate on the LUT, never by re-uploading sprites.
- Positions snap to whole pixels at render (`Math.round` of the physics/script position). No sub-pixel tweening, no interpolation between physics steps.
- Nine-slice: corners draw 1:1. Edges and center stretch or tile per the rule. Never scale corners.
- Text uses bitmap fonts only.
- Post-processing runs at native resolution, in component order, before the upscale.
- WebGL2 and Canvas2D backends must produce identical pixels (golden-image tests).
