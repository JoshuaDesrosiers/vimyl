/**
 * Hot reload of a component class.
 *
 * When a script is saved and its class is re-evaluated, every live instance (including
 * pooled prefab instances) is replaced by an instance of the new class. Fields whose key and
 * type still match keep their values; new fields start at their defaults; removed
 * fields move to `__extra`, so rolling the change back restores them. A retyped field
 * restarts at its default. Instances keep their
 * position in the node, their execution order and their enabled state. The new instance is
 * awake and `start` runs again.
 *
 * Prefab templates store plain values, not instances, so they pick up the new schema on the
 * next spawn without any work here.
 */
import type { ComponentSchema, Value } from "@griddle/lang";
import { ZERO_SPAN, valuesEqual } from "@griddle/lang";
import { PHASE, construct, type Component, type ComponentClass, type ExtraField } from "./component";
import { extractClass, type ExtractOptions } from "./extract";
import type { Scene } from "./scene";
import { coerceValue } from "./serialize";
import type { CoreDiagnostic } from "./types";
import { liveFromValue, valueFromLive } from "./values";

/** How a schema changed. */
export interface SchemaDiff {
  /** Same key and same type: the value is kept. */
  kept: string[];
  /** New keys, which start at their defaults. */
  added: string[];
  /** Keys that disappeared. Their values move to `__extra`. */
  removed: string[];
  /** Same key, different type. They restart at the new default. */
  retyped: string[];
}

/**
 * Compares two schemas of the same component.
 *
 * @example
 * diffSchemas(oldSchema, newSchema).kept; // ["speed", "jumpVelocity"]
 */
export function diffSchemas(before: ComponentSchema, after: ComponentSchema): SchemaDiff {
  const diff: SchemaDiff = { kept: [], added: [], removed: [], retyped: [] };
  const old = new Map(before.fields.map((f) => [f.key, f]));
  for (const f of after.fields) {
    const o = old.get(f.key);
    if (o === undefined) diff.added.push(f.key);
    else if (o.type === f.type && (f.type !== "list" || o.of === f.of)) diff.kept.push(f.key);
    else diff.retyped.push(f.key);
  }
  const now = new Set(after.fields.map((f) => f.key));
  for (const f of before.fields) if (!now.has(f.key)) diff.removed.push(f.key);
  return diff;
}

/** What {@link hotReload} did. */
export interface ReloadResult {
  diff: SchemaDiff;
  /** Instances replaced. */
  replaced: number;
  diagnostics: CoreDiagnostic[];
}

/**
 * Carries one set of field values from an old schema to a new one.
 * Returns the values in the new schema's order and the entries that must move to `__extra`.
 *
 * @example
 * const { values, extra } = migrateValues(oldSchema, oldValues, newSchema);
 */
export function migrateValues(
  before: ComponentSchema,
  oldValues: readonly (Value | null)[],
  after: ComponentSchema,
  carried: readonly ExtraField[] = [],
): { values: Value[]; extra: ExtraField[] } {
  const oldIndex = new Map(before.fields.map((f, i) => [f.key, i]));
  const values: Value[] = [];
  const extra: ExtraField[] = [];
  const keptKeys = new Set<string>();
  const afterKeys = new Set(after.fields.map((f) => f.key));
  for (const f of after.fields) {
    const i = oldIndex.get(f.key);
    const o = i === undefined ? undefined : before.fields[i];
    const v = i === undefined ? null : oldValues[i]!;
    if (o !== undefined && v !== null && o.type === f.type && (f.type !== "list" || o.of === f.of)) {
      const c = coerceValue(v, f);
      if (c.ok) {
        values.push(c.value);
        keptKeys.add(f.key);
        continue;
      }
    }
    // A key the file carried as an unknown field (an earlier version of the script) comes back.
    const back = i === undefined ? carried.find((e) => e.key === f.key) : undefined;
    const c = back === undefined ? null : coerceValue(back.value, f);
    if (c !== null && c.ok) {
      values.push(c.value);
      keptKeys.add(f.key);
    } else values.push(f.default);
  }
  before.fields.forEach((f, i) => {
    const v = oldValues[i]!;
    if (!keptKeys.has(f.key) && !afterKeys.has(f.key) && v !== null && !valuesEqual(v, f.default)) extra.push({ key: f.key, value: v });
  });
  for (const e of carried) if (!keptKeys.has(e.key) && !extra.some((x) => x.key === e.key)) extra.push(e);
  return { values, extra };
}

/**
 * Replaces a component class in the scene's registry and swaps every live instance.
 * Returns the diagnostics of the new class; if the class cannot even be constructed, nothing is replaced.
 *
 * @example
 * const result = hotReload(scene, "PlayerController", Reloaded.PlayerController);
 */
export function hotReload(scene: Scene, name: string, ctor: ComponentClass, options: ExtractOptions = {}): ReloadResult {
  const registry = scene.registry;
  const old = registry.get(name);
  const opts: ExtractOptions = { source: options.source ?? old?.schema.source ?? { script: "" }, category: options.category ?? old?.schema.category ?? "Scripts" };
  const { schema, diagnostics, constructed } = extractClass(name, ctor, opts);
  if (!constructed) {
    return { diff: { kept: [], added: [], removed: [], retyped: [] }, replaced: 0, diagnostics };
  }
  const info = registry.register(name, ctor, schema);
  if (old === undefined) return { diff: diffSchemas({ ...schema, fields: [] }, schema), replaced: 0, diagnostics };

  const diff = diffSchemas(old.schema, schema);
  let replaced = 0;
  const targets: Component[] = [];
  for (const node of scene.nodes) if (node !== null) for (const c of node.components) if (c.__info === old) targets.push(c);

  for (const c of targets) {
    const rec = c as unknown as Record<string, unknown>;
    const oldValues = old.schema.fields.map((f) => valueFromLive(rec[f.key], f, c.__unresolved?.[f.key]));
    const migrated = migrateValues(old.schema, oldValues, schema, c.__extra);
    let fresh: Component;
    try {
      fresh = construct(info, c.node);
    } catch (e) {
      diagnostics.push({
        severity: "error",
        code: "core/hot-reload",
        message: `\`${name}\` on \`${c.node.id}\` kept its old code: constructing the new class threw ${e instanceof Error ? e.message : String(e)}`,
        span: ZERO_SPAN,
        component: name,
        nodeId: c.node.id,
      });
      continue;
    }
    const target = fresh as unknown as Record<string, unknown>;
    schema.fields.forEach((f, i) => {
      target[f.key] = liveFromValue(migrated.values[i]!, f, target[f.key]);
    });
    fresh.__extra = migrated.extra;
    if (c.__template !== null) {
      const t = migrateValues(old.schema, c.__template.values, schema);
      fresh.__template = { values: t.values, enabled: c.__template.enabled, extra: fresh.__extra };
    }
    replaceComponent(scene, c, fresh);
    replaced++;
  }
  return { diff, replaced, diagnostics };
}

/**
 * Swaps a component for a fresh instance of another class in place. The old one gets
 * `onDisable` and `onDestroy`; the new one takes its position in the node and in every
 * dispatch list, keeps the enabled state, and awakes if the old one was awake.
 *
 * @example
 * replaceComponent(scene, old, construct(info, old.node));
 */
export function replaceComponent(scene: Scene, old: Component, fresh: Component): void {
  const wasAwake = old.__phase === PHASE.awake;
  const enabled = old.__enabled;
  scene.destroyComponent(old);
  const list = old.node.components;
  const at = list.indexOf(old);
  if (at >= 0) list[at] = fresh;
  scene.dispatcher.remove(old);
  old.__dead = true;
  fresh.__order = old.__order;
  fresh.__enabled = enabled;
  scene.dispatcher.add(fresh);
  if (wasAwake) {
    scene.awakeComponent(fresh);
    scene.refreshLive(fresh);
  }
}
