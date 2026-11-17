/**
 * TEST-ONLY: the example file, and a generator of random but meaningful operations over it.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_SCHEMAS, ZERO_SPAN, createRegistry, parse, type ComponentSchema, type FileNode, type Value } from "@griddle/lang";
import { EXAMPLE_SCRIPT_SCHEMAS } from "../../../../packages/lang/src/test-script-schemas";
import { newComponent, newNode, type Op } from "./ops";
import { allNodeIds, findIn, findNode, rootsOf, uniqueName, walk, type CompAddr, type NodeAddr, type Owner } from "./tree";

/** Absolute path of a file in the repository (does not use `new URL`, which a DOM test environment replaces). */
export function repoFile(rel: string): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../../..", rel);
}

/** The text of `examples/hud.grd`. */
export const HUD_TEXT = readFileSync(repoFile("examples/hud.grd"), "utf8");

/** The parsed example file. */
export function hudFile(): FileNode {
  const { file, diagnostics } = parse(HUD_TEXT);
  if (diagnostics.some((d) => d.severity === "error")) throw new Error("hud.grd does not parse");
  return file;
}

/** Built-in and example script schemas. */
export const TEST_SCHEMAS: ComponentSchema[] = [...BUILTIN_SCHEMAS, ...EXAMPLE_SCRIPT_SCHEMAS];
export const TEST_REGISTRY = createRegistry(TEST_SCHEMAS);

/** Picks an integer in [0, n). */
export type Pick = (n: number) => number;

function owners(file: FileNode): Owner[] {
  return file.decls.filter((d): d is Owner => d.kind === "artboard" || d.kind === "prefab");
}

/** Every node of the file with its owner name. */
function allNodes(file: FileNode): NodeAddr[] {
  const out: NodeAddr[] = [];
  for (const o of owners(file)) walk(rootsOf(o), (n) => out.push({ owner: o.name, id: n.id }));
  return out;
}

function allComponents(file: FileNode): CompAddr[] {
  const out: CompAddr[] = [];
  for (const o of owners(file)) {
    if (o.kind === "prefab") o.components.forEach((_, index) => out.push({ owner: o.name, id: null, index }));
    walk(rootsOf(o), (n) => n.components.forEach((_, index) => out.push({ owner: o.name, id: n.id, index })));
  }
  return out;
}

function numberValue(fs: ComponentSchema["fields"][number], pick: Pick): Value | null {
  switch (fs.type) {
    case "number":
    case "int":
      return { t: "num", v: fs.type === "int" ? pick(20) : pick(40) / 4 };
    case "bool":
      return { t: "bool", v: pick(2) === 0 };
    case "text":
      return { t: "str", v: `t${pick(9)}` };
    case "vec2":
      return { t: "vec", x: pick(30), y: pick(30) };
    default:
      return null;
  }
}

/** A random operation that applies to `file` (the generator looks at the file, so most operations are valid). */
export function randomOp(file: FileNode, pick: Pick): Op {
  const nodes = allNodes(file);
  const comps = allComponents(file);
  const pickNode = (): NodeAddr => nodes[pick(nodes.length)]!;
  const nothing: Op = { t: "removeNode", node: { owner: "none", id: "none" } };
  const withAt = nodes.filter((a) => ["rect", "sprite", "nineslice", "text"].includes(findNode(file, a)?.nodeType ?? ""));
  const texts = nodes.filter((a) => findNode(file, a)?.nodeType === "text");
  switch (nodes.length === 0 ? 1 : pick(16)) {
    case 0: {
      if (withAt.length === 0) return nothing;
      const a = withAt[pick(withAt.length)]!;
      return { t: "setProp", node: a, key: "at", value: { t: "vec", x: pick(90), y: pick(60) } };
    }
    case 1: {
      const board = owners(file).find((o) => o.kind === "artboard")!;
      const id = uniqueName(["box", "tile", "dot"][pick(3)]!, allNodeIds(file));
      const nodesHere = allNodes(file).filter((n) => n.owner === board.name);
      const parent = pick(3) === 0 && nodesHere.length > 0 ? nodesHere[pick(nodesHere.length)]!.id : null;
      const parentNode = parent === null ? null : findIn(rootsOf(board), parent);
      const idx = pick((parentNode === null ? rootsOf(board).length : parentNode.children.length) + 1);
      return { t: "insertNode", owner: board.name, parent, index: idx, node: randomNode(id, pick) };
    }
    case 2:
      return { t: "removeNode", node: pickNode() };
    case 3: {
      const a = pickNode();
      const sameOwner = nodes.filter((n) => n.owner === a.owner);
      const parent = pick(3) === 0 ? null : sameOwner[pick(sameOwner.length)]!.id;
      return { t: "moveNode", node: a, parent, index: pick(4) };
    }
    case 4: {
      const a = pickNode();
      const types = TEST_SCHEMAS.map((s) => s.type);
      return { t: "insertComponent", at: { owner: a.owner, id: a.id, index: pick(4) }, component: newComponent(types[pick(types.length)]!) };
    }
    case 5:
      return comps.length === 0 ? { t: "removeComponent", at: { owner: "x", id: "y", index: 0 } } : { t: "removeComponent", at: comps[pick(comps.length)]! };
    case 6:
      return comps.length === 0 ? { t: "moveComponent", at: { owner: "x", id: "y", index: 0 }, to: 0 } : { t: "moveComponent", at: comps[pick(comps.length)]!, to: pick(4) };
    case 7:
    case 8:
    case 9: {
      if (comps.length === 0) return { t: "setDisabled", at: { owner: "x", id: "y", index: 0 }, disabled: true };
      const at = comps[pick(comps.length)]!;
      const comp = findComp(file, at);
      const schema = TEST_REGISTRY.get(comp?.type ?? "");
      if (schema === undefined || schema.fields.length === 0) return { t: "setDisabled", at, disabled: pick(2) === 0 };
      const fs = schema.fields[pick(schema.fields.length)]!;
      const value = pick(5) === 0 ? null : numberValue(fs, pick);
      return value === null && fs.type !== "number" ? { t: "setDisabled", at, disabled: pick(2) === 0 } : { t: "setField", at, key: fs.key, value };
    }
    case 10: {
      const sprites = file.decls.filter((d) => d.kind === "sprite");
      const s = sprites[pick(sprites.length)]!;
      if (s.kind !== "sprite") return { t: "paintPixels", sprite: "", frame: 0, changes: [] };
      const f = pick(s.frames.length);
      const chars = "kswgryc.";
      const changes = Array.from({ length: 1 + pick(5) }, () => ({ x: pick(s.width), y: pick(s.height), ch: chars[pick(chars.length)]! }));
      return { t: "paintPixels", sprite: s.name, frame: f, changes };
    }
    case 11: {
      const vm = file.decls.find((d) => d.kind === "viewmodel");
      if (vm === undefined || vm.kind !== "viewmodel") return { t: "removeVmProp", vm: "x", index: 0 };
      const name = uniqueName("prop", new Set(vm.props.map((p) => p.name)));
      return { t: "insertVmProp", vm: vm.name, index: pick(vm.props.length + 1), prop: { kind: "viewmodel-prop", name, type: "number", default: { t: "num", v: pick(10) }, range: null, span: ZERO_SPAN, comments: [] } };
    }
    case 12: {
      const vm = file.decls.find((d) => d.kind === "viewmodel");
      if (vm === undefined || vm.kind !== "viewmodel") return { t: "removeVmProp", vm: "x", index: 0 };
      return { t: "removeVmProp", vm: vm.name, index: pick(vm.props.length) };
    }
    case 13: {
      const vm = file.decls.find((d) => d.kind === "viewmodel");
      if (vm === undefined || vm.kind !== "viewmodel" || vm.props.length === 0) return { t: "renameVmProp", vm: "x", from: "a", to: "b" };
      const p = vm.props[pick(vm.props.length)]!;
      return { t: "renameVmProp", vm: vm.name, from: p.name, to: `${p.name}_${pick(3)}` };
    }
    case 14: {
      const a = pickNode();
      return { t: "renameNode", node: a, to: uniqueName(`${a.id}_x`, allNodeIds(file)) };
    }
    default: {
      if (texts.length === 0) return nothing;
      const a = texts[pick(texts.length)]!;
      return { t: "setProp", node: a, key: "color", value: pick(3) === 0 ? null : { t: "ident", v: "wyrk"[pick(4)]! } };
    }
  }
}

function randomNode(id: string, pick: Pick) {
  const type = (["rect", "group", "text", "sprite"] as const)[pick(4)]!;
  const extra: Record<string, Value> = {};
  if (type === "sprite") extra.sprite = { t: "ident", v: "gem" };
  if (type !== "group" && pick(2) === 0) extra.at = { t: "vec", x: 3, y: 4 };
  return newNode(type, id, extra);
}

function findComp(file: FileNode, at: CompAddr) {
  const o = owners(file).find((x) => x.name === at.owner);
  if (o === undefined) return null;
  if (at.id === null) return o.kind === "prefab" ? (o.components[at.index] ?? null) : null;
  return findIn(rootsOf(o), at.id)?.components[at.index] ?? null;
}
