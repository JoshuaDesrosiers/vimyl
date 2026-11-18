/**
 * Turning document operations into patches of the running scene. The editor never reloads the scene for an edit it can apply
 * in place: moving or resizing a node, changing its text or look, setting a component field, setting a view model default.
 * Everything else (adding, removing and moving nodes, enabling components, changing the artboard) returns `null` and the
 * stage rebuilds the scene from the AST.
 */
import type { Scene } from "@griddle/core";
import type { FileNode, SchemaRegistry, Value } from "@griddle/lang";
import type { Op, PixelChange } from "../model/ops";
import { componentAt, findNode, type NodeAddr } from "../model/tree";

/** One in-place change of the scene. */
export type LivePatch =
  | { k: "pos"; id: string; x: number; y: number }
  | { k: "size"; id: string; w: number; h: number }
  | { k: "str"; id: string; prop: "text" | "fill" | "color" | "align" | "sprite" | "font" | "blend"; value: string }
  | { k: "opacity"; id: string; value: number }
  | { k: "frame"; id: string; value: number }
  | { k: "tsize"; id: string; size: number }
  | { k: "field"; id: string; type: string; key: string; value: Value }
  | { k: "vm"; vm: string; prop: string; value: number | string | boolean }
  | { k: "pixels"; sprite: string; frame: number; changes: readonly PixelChange[] };

/** Writes changed texels of a sprite frame into the live atlas (`StageHost.paintPixels`). Returns false when the sprite or frame is not in the scene. */
export type PixelPatcher = (sprite: string, frame: number, changes: readonly PixelChange[]) => boolean;

/** What decides whether an operation can be patched. */
export interface PatchContext {
  /** The artboard the stage shows. Operations on other owners are not visible and need no patch (they return `[]`). */
  owner: string;
  /** The document after the operations (to read the component a field belongs to). */
  file: FileNode;
  registry: SchemaRegistry;
}

/** Whether the node is a text node (the only form with `font=` and `size=`). */
const isText = (file: FileNode, at: NodeAddr): boolean => findNode(file, at)?.nodeType === "text";

const STR_PROPS = new Set(["text", "fill", "color", "align", "sprite", "font", "blend"]);

/**
 * The patches for a list of applied operations, or `null` when the scene must be rebuilt. An empty list means nothing visible changed.
 *
 * @example
 * const patches = patchesFor(change.ops, { owner: "Hud", file, registry });
 * if (patches === null) rebuild(); else applyPatches(scene, patches);
 */
export function patchesFor(ops: readonly Op[], ctx: PatchContext): LivePatch[] | null {
  const out: LivePatch[] = [];
  for (const op of ops) {
    switch (op.t) {
      case "setProp": {
        if (op.node.owner !== ctx.owner) break;
        const v = op.value;
        if (op.key === "at" && v !== null && v.t === "vec") out.push({ k: "pos", id: op.node.id, x: v.x, y: v.y });
        else if (op.key === "size" && v !== null && v.t === "vec") out.push({ k: "size", id: op.node.id, w: v.x, h: v.y });
        else if (STR_PROPS.has(op.key) && v !== null && (v.t === "str" || v.t === "ident")) out.push({ k: "str", id: op.node.id, prop: op.key as "text", value: v.v });
        else if (op.key === "frame") out.push({ k: "frame", id: op.node.id, value: v !== null && v.t === "num" ? v.v : 0 });
        else if (op.key === "opacity") out.push({ k: "opacity", id: op.node.id, value: v !== null && v.t === "num" ? v.v : 1 });
        else if (op.key === "blend" && v === null) out.push({ k: "str", id: op.node.id, prop: "blend", value: "normal" });
        // `font=` and `size=` are removed from the file when they go back to the default: the scene gets the default too.
        else if (op.key === "font" && v === null && isText(ctx.file, op.node)) out.push({ k: "str", id: op.node.id, prop: "font", value: "" });
        else if (op.key === "size" && v !== null && v.t === "num") out.push({ k: "tsize", id: op.node.id, size: v.v });
        else if (op.key === "size" && v === null && isText(ctx.file, op.node)) out.push({ k: "tsize", id: op.node.id, size: 1 });
        else return null;
        break;
      }
      case "setField": {
        if (op.at.owner !== ctx.owner || op.at.id === null) {
          if (op.at.owner === ctx.owner) return null;
          break;
        }
        const c = componentAt(ctx.file, op.at);
        const fs = c === null ? undefined : ctx.registry.get(c.type)?.fields.find((f) => f.key === op.key);
        if (c === null || fs === undefined) return null;
        out.push({ k: "field", id: op.at.id, type: c.type, key: op.key, value: op.value ?? fs.default });
        break;
      }
      case "replaceVmProp": {
        const decl = ctx.file.decls.find((d) => d.kind === "viewmodel" && d.name === op.vm);
        const v = op.prop.default;
        if (decl === undefined || decl.kind !== "viewmodel" || v === null || (v.t !== "num" && v.t !== "str" && v.t !== "bool")) return null;
        out.push({ k: "vm", vm: op.vm, prop: op.prop.name, value: v.v });
        break;
      }
      case "paintPixels":
        // Texels of the shared atlas: every instance of the sprite, on every artboard, changes with it.
        out.push({ k: "pixels", sprite: op.sprite, frame: op.frame, changes: op.changes });
        break;
      default:
        return null;
    }
  }
  return out;
}

/**
 * Applies patches to a scene. Returns false when a target is missing (the scene is out of step with the document), so the
 * caller rebuilds. Field edits take effect with `scene.refresh()`. Pixel patches go through `pixels` (the atlas is not part of the scene).
 */
export function applyPatches(scene: Scene, patches: readonly LivePatch[], pixels?: PixelPatcher): boolean {
  let ok = true;
  for (const p of patches) {
    switch (p.k) {
      case "pos": {
        const n = scene.find(p.id);
        if (n === null) ok = false;
        else {
          n.x = p.x;
          n.y = p.y;
        }
        break;
      }
      case "size": {
        const n = scene.find(p.id);
        if (n === null) ok = false;
        else {
          n.width = p.w;
          n.height = p.h;
        }
        break;
      }
      case "str": {
        const n = scene.find(p.id);
        if (n === null) ok = false;
        else n[p.prop] = p.value;
        break;
      }
      case "tsize": {
        const n = scene.find(p.id);
        if (n === null) ok = false;
        else n.fontSize = p.size;
        break;
      }
      case "opacity": {
        const n = scene.find(p.id);
        if (n === null) ok = false;
        else n.opacity = p.value;
        break;
      }
      case "frame": {
        const n = scene.find(p.id);
        if (n === null) ok = false;
        else n.frame = p.value;
        break;
      }
      case "field": {
        const n = scene.find(p.id);
        const c = n?.components.find((x) => x.__info.schema.type === p.type);
        if (c === undefined) ok = false;
        else scene.setField(c, p.key, p.value);
        break;
      }
      case "vm": {
        const vm = scene.viewModels.get(p.vm);
        if (vm === undefined || !vm.set(p.prop, p.value)) ok = false;
        break;
      }
      case "pixels": {
        if (pixels === undefined || !pixels(p.sprite, p.frame, p.changes)) ok = false;
        break;
      }
    }
  }
  return ok;
}
