/**
 * `GriddleBundle`: what a finished project looks like to the player.
 *
 * It holds the runtime half of a `.grd` file (artboards, view models, prefabs, timelines, machines) as an AST without
 * source positions, the render assets (atlas and palettes, already packed), and the schemas of every component the scene
 * uses. Loading one runs no lexer, parser or validator. `encodeBundle` writes the binary container (`container.ts`) and
 * `decodeBundle` reads it back.
 */
import type { ComponentSchema, Diagnostic, FileNode } from "@griddle/lang";
import { diag, ZERO_SPAN } from "@griddle/lang";
import type { RenderAssetsData } from "@griddle/render";
import { decodeContainer, encodeContainer } from "./container";

/** The one bundle version this player reads. */
export const BUNDLE_VERSION = 1;

/** What an artboard needs, worked out at export so mounting never walks the tree. */
export interface ArtboardUses {
  /** Any physics component in the artboard or a prefab: Rapier is loaded. */
  physics: boolean;
  /** The artboard asks for the deterministic Rapier build. */
  deterministic: boolean;
  /** Names of the `@griddle/fx` components in use. Only those are imported. */
  fx: string[];
  /** Any `Accessible` component. */
  a11y: boolean;
}

/** One artboard of the bundle. */
export interface ArtboardInfo {
  name: string;
  width: number;
  height: number;
  /** The artboard's accessible name (`label="..."`), or `null`. */
  label: string | null;
  uses: ArtboardUses;
}

/**
 * A compiled project.
 *
 * @example
 * const result = await load(source);
 * if (result.ok) await mount(container, result.bundle);
 */
export interface GriddleBundle {
  v: 1;
  /** Artboards, view models, prefabs, timelines and machines. No palettes, sprites or scripts: those are in `assets`/`scripts`. */
  file: FileNode;
  /** Packed atlas, palettes, sprite frames, nine-slice rules and fonts. */
  assets: RenderAssetsData;
  /** The schema of every component type the scene uses, built-in or from a script. */
  schemas: ComponentSchema[];
  /** Script module specifiers, as written in `script "..."`, in declaration order. The host supplies the modules. */
  scripts: string[];
  artboards: ArtboardInfo[];
}

/** What {@link decodeBundle} and {@link checkBundle} return. */
export type BundleResult = { ok: true; bundle: GriddleBundle } | { ok: false; diagnostics: Diagnostic[] };

const fail = (code: string, message: string, hint?: string): BundleResult => ({ ok: false, diagnostics: [diag("error", code, message, ZERO_SPAN, hint)] });

/** A copy of `x` with every source position replaced by the same zero position: a bundle has no source to point at. */
export function zeroSpans<T>(x: T): T {
  if (Array.isArray(x)) return x.map(zeroSpans) as unknown as T;
  if (x !== null && typeof x === "object" && !ArrayBuffer.isView(x)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(x)) {
      const value = (x as Record<string, unknown>)[key];
      if (key === "span" || key === "toSpan" || key === "valueSpan" || key === "versionSpan") out[key] = ZERO_SPAN;
      else if (key === "rowSpans") continue;
      else out[key] = zeroSpans(value);
    }
    return out as T;
  }
  return x;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 65536;

/**
 * Checks the shape of a decoded value. Deep contents (every node of the tree) are not walked: `loadScene` reports what it
 * cannot use, and the player turns an exception into a `runtime/bundle-corrupt` diagnostic.
 *
 * @example
 * const r = checkBundle(JSON.parse(text));
 */
export function checkBundle(value: unknown): BundleResult {
  if (!isRecord(value)) return fail("runtime/bundle-format", "a bundle is an object");
  if (value["v"] === undefined) return fail("runtime/bundle-format", "this is not a Griddle bundle (it has no `v` version field)");
  if (value["v"] !== BUNDLE_VERSION) {
    return fail("runtime/bundle-version", `this bundle is version ${String(value["v"])}, but this player reads version ${BUNDLE_VERSION}`, "export the project again with a matching @griddle/runtime");
  }
  const file = value["file"];
  if (!isRecord(file) || file["kind"] !== "file" || !Array.isArray(file["decls"])) return fail("runtime/bundle-corrupt", "the bundle has no scene (`file.decls`)");
  const assets = value["assets"];
  const atlas = isRecord(assets) ? assets["atlas"] : undefined;
  if (!isRecord(assets) || !isRecord(atlas) || !(atlas["index"] instanceof Uint8Array) || !isCount(atlas["width"]) || !isCount(atlas["height"])) {
    return fail("runtime/bundle-corrupt", "the bundle has no atlas (`assets.atlas`)");
  }
  if (!Array.isArray(assets["palettes"]) || !Array.isArray(assets["sprites"]) || !Array.isArray(assets["nineSlices"]) || !isRecord(assets["font"]) || !isRecord(assets["backgrounds"])) {
    return fail("runtime/bundle-corrupt", "the bundle's render assets are incomplete");
  }
  const fonts = assets["fonts"];
  if (fonts !== undefined && (!Array.isArray(fonts) || !(fonts as unknown[]).every((f) => isRecord(f) && typeof f["name"] === "string" && typeof f["chars"] === "string" && isCount(f["glyphW"]) && isCount(f["glyphH"]) && isCount(f["advance"])))) {
    return fail("runtime/bundle-corrupt", "a font of the bundle is not valid");
  }
  for (const p of assets["palettes"] as unknown[]) {
    if (!isRecord(p) || !(p["rgba"] instanceof Uint32Array) || typeof p["name"] !== "string") return fail("runtime/bundle-corrupt", "a palette of the bundle is not valid");
  }
  if (!Array.isArray(value["schemas"]) || !(value["schemas"] as unknown[]).every((s) => isRecord(s) && typeof s["type"] === "string" && Array.isArray(s["fields"]))) {
    return fail("runtime/bundle-corrupt", "the bundle's component schemas are not valid");
  }
  if (!Array.isArray(value["scripts"]) || !(value["scripts"] as unknown[]).every((s) => typeof s === "string")) return fail("runtime/bundle-corrupt", "the bundle's script list is not valid");
  const boards = value["artboards"];
  if (!Array.isArray(boards) || boards.length === 0) return fail("runtime/bundle-corrupt", "the bundle has no artboard");
  for (const b of boards as unknown[]) {
    const uses = isRecord(b) ? b["uses"] : undefined;
    if (
      !isRecord(b) ||
      typeof b["name"] !== "string" ||
      !isCount(b["width"]) ||
      !isCount(b["height"]) ||
      !isRecord(uses) ||
      typeof uses["physics"] !== "boolean" ||
      typeof uses["deterministic"] !== "boolean" ||
      typeof uses["a11y"] !== "boolean" ||
      !Array.isArray(uses["fx"])
    ) {
      return fail("runtime/bundle-corrupt", "an artboard of the bundle is not valid");
    }
  }
  return { ok: true, bundle: value as unknown as GriddleBundle };
}

/**
 * Writes a bundle as the binary container.
 *
 * @example
 * const bytes = encodeBundle(bundle);
 * await writeFile("hud.grdb", bytes);
 */
export function encodeBundle(bundle: GriddleBundle): Uint8Array {
  return encodeContainer(bundle);
}

/**
 * Reads a bundle from bytes. Never throws: a file that is not a bundle, is truncated or has been edited into something
 * unusable becomes `{ ok: false, diagnostics }`.
 *
 * @example
 * const r = decodeBundle(new Uint8Array(buffer));
 * if (r.ok) mount(el, r.bundle);
 */
export function decodeBundle(bytes: Uint8Array | ArrayBuffer): BundleResult {
  const decoded = decodeContainer(bytes);
  if (!decoded.ok) return fail(decoded.code, decoded.message);
  return checkBundle(decoded.value);
}

/** True when the first bytes are the container magic. Used to tell a binary bundle from `.grd` text. */
export function isBundleBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x52 && bytes[2] === 0x44 && bytes[3] === 0x42;
}
