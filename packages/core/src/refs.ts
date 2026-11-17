/**
 * Reference field resolution.
 *
 * `node`, `prefab`, `data` and `asset` fields hold a name after deserialization. When the
 * component awakes, each name is replaced by the live object. A name that does not resolve
 * becomes `null` and a `core/unresolved-reference` diagnostic is reported; the name is
 * remembered so saving the file does not lose it.
 *
 * Node names resolve inside the prefab instance the component belongs to first, then in the
 * artboard. An empty name means "nothing assigned" and resolves to `null` without a diagnostic.
 */
import { ZERO_SPAN, type FieldSchema, type FieldType } from "@griddle/lang";
import type { Component } from "./component";
import type { SceneNode } from "./node";
import type { Scene } from "./scene";
import { isRefType } from "./values";

/**
 * Finds a node by id as seen from `from`: inside its own prefab instance first, then in the scene.
 *
 * @example
 * const target = lookupNode(scene, component.node, "ghost");
 */
export function lookupNode(scene: Scene, from: SceneNode, id: string): SceneNode | null {
  for (let n: SceneNode | null = from; n !== null; n = n.parent) {
    if (n.owner !== null) {
      if (n.id === id) return n;
      return n.find(id) ?? scene.find(id);
    }
  }
  return scene.find(id);
}

function resolveName(scene: Scene, c: Component, type: FieldType, name: string): unknown {
  switch (type) {
    case "node":
      return lookupNode(scene, c.node, name);
    case "prefab":
      return scene.prefabs.get(name) ?? null;
    case "data":
      return scene.viewModels.get(name)?.data ?? null;
    default:
      return scene.assets(name) ?? null;
  }
}

function resolveOne(scene: Scene, c: Component, fs: FieldSchema, type: FieldType, live: unknown): unknown {
  if (typeof live !== "string") return live === undefined ? null : live;
  if (live === "") return null;
  const found = resolveName(scene, c, type, live);
  if (found === null) {
    if (c.__unresolved === null) c.__unresolved = {};
    c.__unresolved[fs.key] = live;
    scene.report({
      severity: "warning",
      code: "core/unresolved-reference",
      message: `\`${c.__info.name}.${fs.key}\` refers to ${type} \`${live}\`, which does not exist`,
      span: ZERO_SPAN,
      hint: `check the name, or assign the field in the inspector`,
      component: c.__info.name,
      nodeId: c.node.id,
    });
  } else if (c.__unresolved !== null) {
    delete c.__unresolved[fs.key];
  }
  return found;
}

/**
 * Replaces the names in every reference field of a component with live objects.
 * Fields that already hold objects are left alone.
 *
 * @example
 * resolveRefs(scene, component);
 */
export function resolveRefs(scene: Scene, c: Component): void {
  const fields = c.__info.schema.fields;
  const rec = c as unknown as Record<string, unknown>;
  for (let i = 0; i < fields.length; i++) {
    const fs = fields[i]!;
    if (isRefType(fs.type)) {
      rec[fs.key] = resolveOne(scene, c, fs, fs.type, rec[fs.key]);
    } else if (fs.type === "list" && fs.of !== undefined && isRefType(fs.of)) {
      const items = rec[fs.key];
      if (Array.isArray(items)) {
        for (let k = 0; k < items.length; k++) items[k] = resolveOne(scene, c, fs, fs.of, items[k]);
      }
    }
  }
}
