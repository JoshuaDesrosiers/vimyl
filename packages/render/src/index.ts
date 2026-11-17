/**
 * @griddle/render: WebGL2 and Canvas2D backends, the palette-indexed atlas, nine-slice
 * expansion, post passes and the scene renderer.
 *
 * Both backends draw the same pixels at native resolution and upscale once by an integer factor.
 *
 * @example
 * import { createBackend, RenderAssets, SceneRenderer, computeLayout } from "@griddle/render";
 * const backend = createBackend(canvas);
 * const assets = new RenderAssets(data);
 * assets.upload(backend);
 * backend.resize(width, height, devicePixelRatio);
 * const renderer = new SceneRenderer(assets);
 * renderer.render(backend, scene, [], computeLayout(width, height, devicePixelRatio, 96, 64).scale);
 */
export { LUT_WIDTH, PASS_INTS } from "./backend";
export type { Backend, BackendChoice, BackendKind, BackendOptions, FrameTarget, PostPass, PostPassDef } from "./backend";
export { BackendUnavailableError, createBackend, probeWebGL2 } from "./create-backend";
export type { CreateBackendOptions } from "./create-backend";
export { Canvas2DBackend, browserEnv } from "./canvas2d";
export type { Canvas2DEnv, Context2DLike, Scratch } from "./canvas2d";
export { WebGL2Backend, probeSpriteProgram } from "./webgl2";
export type { GL } from "./gl";
export { IndexAtlas } from "./atlas";
export { nextPow2, ShelfAtlas } from "./atlas-packer";
export type { Region } from "./atlas-packer";
export { DrawList, FLAG, STRIDE, colorBits } from "./draw-list";
export { rasterize } from "./raster";
export { backingSize, computeLayout, integerScale } from "./layout";
export type { Layout } from "./layout";
export { MAX_PIECES, NineSliceCache, PIECE_STRIDE, expandNineSlice } from "./nine-slice";
export type { CachedSlice, NineSliceRule } from "./nine-slice";
export { frameOf, mapAxis, paintTarget, stretchAxis } from "./paint-map";
export type { PaintSurface, PaintTarget } from "./paint-map";
export { DitherVignettePass, OutlinePass, PaletteLockPass, ScanlinesPass, getPostPass, postPassNames, registerPostPass } from "./post";
export { TRANSPARENT, alpha, blue, green, luma, normalizeColor, packRGBA, parseColor, red } from "./color";
export { BitmapFont } from "./font";
export { MITE_ADVANCE, miteChars, MITE_H, MITE_W, miteGlyphPixels } from "./mite";
export type { FontData } from "./font";
export { RenderAssets } from "./assets";
export type { NineSliceData, PaletteData, PalettePreset, RenderAssetsData, SpriteData, SpriteEntry } from "./assets";
export { buildAssetsData } from "./build-assets";
export type { BuildResult } from "./build-assets";
export { SceneRenderer } from "./scene-renderer";
export type { RenderFx } from "./scene-renderer";
