/**
 * The file the stage runs. The stage shows the artboard through the real runtime but never runs scripts (they run only in
 * the sandboxed play frame) and never needs physics, so components that belong to scripts or to physics are left out of the
 * text it mounts; with "post-fx" off the post-processing components are left out too. When a prefab is being edited, a
 * small preview artboard holding the prefab replaces the artboards.
 */
import { ZERO_SPAN, type ArtboardNode, type ComponentNode, type DeclNode, type FileNode, type PrefabNode, type SceneNode, type SchemaRegistry } from "@griddle/lang";

/** The name of the synthetic artboard that previews a prefab. */
export const PREVIEW_ARTBOARD = "PrefabPreview";
/** The id of the node that stands for the prefab itself in that preview. */
export const PREVIEW_ROOT = "prefab_root";

/** What the stage mounts. */
export interface StageSource {
  file: FileNode;
  /** The artboard to run. */
  artboard: string;
  /** The preview's root node id when a prefab is shown, else `null`. */
  rootId: string | null;
}

/** Options of {@link stageSource}. */
export interface StageOptions {
  /** Keep post-processing components (Scanlines, DitherVignette, ...). */
  fx: boolean;
}

function keeps(c: ComponentNode, registry: SchemaRegistry, opts: StageOptions): boolean {
  const s = registry.get(c.type);
  if (s === undefined) return false;
  if (typeof s.source === "object") return false;
  if (s.category === "Physics") return false;
  if (s.category === "Post-processing" && !opts.fx) return false;
  return true;
}

function cleanNodes(nodes: readonly SceneNode[], registry: SchemaRegistry, opts: StageOptions): SceneNode[] {
  return nodes.map((n) => ({ ...n, components: n.components.filter((c) => keeps(c, registry, opts)), children: cleanNodes(n.children, registry, opts) }));
}

function previewBoard(file: FileNode, prefab: PrefabNode, registry: SchemaRegistry, opts: StageOptions): ArtboardNode {
  const sprite = file.decls.find((d) => d.kind === "sprite" && d.name === prefab.sprite);
  const sw = sprite !== undefined && sprite.kind === "sprite" ? sprite.width : 8;
  const sh = sprite !== undefined && sprite.kind === "sprite" ? sprite.height : 8;
  const w = Math.max(32, sw + 16);
  const h = Math.max(32, sh + 16);
  const root: SceneNode = {
    kind: "node",
    nodeType: "sprite",
    id: PREVIEW_ROOT,
    // Centered in the preview (whole pixels).
    props: { at: { t: "vec", x: (w - sw) >> 1, y: (h - sh) >> 1 }, sprite: { t: "ident", v: prefab.sprite } },
    bind: null,
    children: cleanNodes(prefab.children, registry, opts),
    components: prefab.components.filter((c) => keeps(c, registry, opts)),
    span: ZERO_SPAN,
    comments: [],
    trailingComments: [],
  };
  return {
    kind: "artboard",
    name: PREVIEW_ARTBOARD,
    width: w,
    height: h,
    // transparent: a prefab has no artboard, so no artboard background is drawn behind it
    bg: null,
    label: `Preview of prefab ${prefab.name}`,
    physics: null,
    nodes: [root],
    span: ZERO_SPAN,
    comments: [],
    trailingComments: [],
  };
}

/**
 * The file and artboard the stage mounts for `owner` (an artboard name, or a prefab to preview).
 *
 * @example
 * const { file: staged, artboard } = stageSource(file, "Hud", registry, { fx: true });
 */
export function stageSource(file: FileNode, owner: string | null, registry: SchemaRegistry, opts: StageOptions): StageSource | null {
  const prefab = file.decls.find((d): d is PrefabNode => d.kind === "prefab" && d.name === owner);
  const firstBoard = file.decls.find((d): d is ArtboardNode => d.kind === "artboard");
  const decls: DeclNode[] = file.decls.map((d) => {
    if (d.kind === "artboard") return { ...d, nodes: cleanNodes(d.nodes, registry, opts) };
    if (d.kind === "prefab") return { ...d, components: d.components.filter((c) => keeps(c, registry, opts)), children: cleanNodes(d.children, registry, opts) };
    return d;
  });
  if (prefab !== undefined) {
    const preview = previewBoard(file, prefab, registry, opts);
    // Timelines and machines name nodes of the artboards, which are not part of the preview.
    const rest = decls.filter((d) => d.kind !== "artboard" && d.kind !== "timeline" && d.kind !== "machine");
    return { file: { ...file, decls: [preview, ...rest] }, artboard: PREVIEW_ARTBOARD, rootId: PREVIEW_ROOT };
  }
  const name = owner !== null && file.decls.some((d) => d.kind === "artboard" && d.name === owner) ? owner : (firstBoard?.name ?? null);
  if (name === null) return null;
  return { file: { ...file, decls }, artboard: name, rootId: null };
}
