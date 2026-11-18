import "../theme/categories.css";
import { memo, useId, useMemo } from "react";
import { printValue, type ComponentSchema, type FieldSchema } from "@griddle/lang";
import { useEditor } from "../app/context";
import { categoryClass, fieldGlyph, fieldTypeName, unknownFields } from "../model/schemas";
import { announce } from "../theme/announce";
import type { MenuEntry } from "../theme/Menu";
import { MenuButton } from "../theme/MenuButton";
import { useSignalValue } from "../theme/use-signal";
import { FieldControl, type FieldContext } from "./FieldControl";
import { copyValues, enabledOps, isChanged, moveOps, pasteOps, removeOps, resetOps, setFieldOps, sharedValue, type SharedComponent } from "./multi";

/** Props of {@link ComponentSection}. */
export interface ComponentSectionProps {
  shared: SharedComponent;
  /** The component's schema, or `undefined` when none is known (its script is missing). */
  schema: ComponentSchema | undefined;
  ctx: FieldContext;
  /** Whether the component can move up or down on at least one target (the menu items are disabled otherwise). */
  canUp: boolean;
  canDown: boolean;
}

/**
 * One component of the selection. Everything in it is generated from the component's `ComponentSchema`: one control per
 * field, chosen by the field's type, in schema order. The header has the enable toggle, the name, the category tag, a link to
 * the script, remove, and a menu (reset, copy values, paste values, move up, move down).
 *
 * With several things selected the component is shown once, mixed values show as an em dash, and an edit goes to all of them.
 */
function ComponentSectionImpl({ shared, schema, ctx, canUp, canDown }: ComponentSectionProps) {
  const editor = useEditor();
  const doc = useSignalValue(editor.doc)!;
  const collapsedSet = useSignalValue(editor.collapsedSections);
  const clip = useSignalValue(editor.clip);
  const bodyId = useId();
  const open = !collapsedSet.has(shared.type);
  const enabled = shared.comps.every((c) => !c.disabled);
  const someEnabled = shared.comps.some((c) => !c.disabled);
  const category = schema?.category ?? "Unknown";
  const gestureKey = `component:${shared.type}:${shared.at.map((a) => `${a.owner}/${a.id ?? ""}`).join(",")}`;

  const run = (label: string, ops: Parameters<typeof doc.run>[1], coalesce?: string) => doc.run(label, ops, coalesce === undefined ? undefined : { coalesce });

  const entries: MenuEntry[] = useMemo(
    () => [
      { kind: "item", id: "reset", label: "Reset to defaults" },
      { kind: "item", id: "copy", label: "Copy values" },
      { kind: "item", id: "paste", label: "Paste values", disabled: clip === null || clip.type !== shared.type, ...(clip !== null && clip.type !== shared.type ? { hint: `copied ${clip.type}` } : {}) },
      { kind: "separator" },
      { kind: "item", id: "up", label: "Move up", disabled: !canUp },
      { kind: "item", id: "down", label: "Move down", disabled: !canDown },
    ],
    [clip, shared.type, canUp, canDown],
  );

  const pick = (id: string) => {
    switch (id) {
      case "reset":
        if (run(`Reset ${shared.type}`, resetOps(shared, schema?.fields.map((f) => f.key) ?? []))) announce(`Reset ${shared.type}`);
        break;
      case "copy": {
        const c = copyValues(shared);
        editor.clip.value = c;
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) void navigator.clipboard.writeText(`${shared.type} ${c.fields.map((f) => `${f.key}: ${printValue(f.value)}`).join("  ")}`).catch(() => undefined);
        announce(`Copied values of ${shared.type}`);
        break;
      }
      case "paste":
        if (clip !== null && run(`Paste ${shared.type}`, pasteOps(shared, clip))) announce(`Pasted values into ${shared.type}`);
        break;
      case "up":
        run(`Move ${shared.type} up`, moveOps(doc.file.peek(), shared, -1));
        break;
      case "down":
        run(`Move ${shared.type} down`, moveOps(doc.file.peek(), shared, 1));
        break;
    }
  };

  const setField = (fs: FieldSchema, v: Parameters<typeof setFieldOps>[2]) => run(`Set ${shared.type}.${fs.key}`, setFieldOps(shared, fs, v), `${gestureKey}.${fs.key}`);
  const gesture = (fs: FieldSchema) => (phase: "start" | "end") => {
    if (phase === "start") doc.history.beginGesture(`${gestureKey}.${fs.key}`);
    else doc.history.endGesture();
  };

  const toggleOpen = () => {
    const next = new Set(collapsedSet);
    if (open) next.add(shared.type);
    else next.delete(shared.type);
    editor.collapsedSections.value = next;
  };

  const unknown = schema === undefined ? [] : [...new Set(shared.comps.flatMap((c) => unknownFields(c, schema)))];
  const script = schema !== undefined && typeof schema.source === "object" ? schema.source.script : null;

  return (
    <section className="sec comp" aria-label={`${shared.type} component`} data-component={shared.type}>
      <div className="row" style={{ cursor: "default", paddingRight: 6, opacity: someEnabled ? 1 : 0.7 }}>
        <input
          type="checkbox"
          className="chk"
          aria-label={`Enable ${shared.type}`}
          checked={enabled}
          ref={(el) => {
            if (el) el.indeterminate = someEnabled && !enabled;
          }}
          onChange={(e) => run(`${e.currentTarget.checked ? "Enable" : "Disable"} ${shared.type}`, enabledOps(shared, e.currentTarget.checked))}
        />
        <button type="button" className="mini cname" aria-expanded={open} aria-controls={bodyId} onClick={toggleOpen} style={{ flex: 1, textAlign: "left", display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}>
          <span aria-hidden="true">{open ? "-" : "+"}</span>
          <span className="cname">{shared.type}</span>
          <span className={categoryClass(category)} style={{ marginLeft: "auto", paddingRight: 8 }}>{category}</span>
        </button>
        {script !== null ? (
          <button type="button" className="mini" title={`Open ${script}`} aria-label={`Open script of ${shared.type}`} onClick={() => editor.openScript(script)}>
            {"{}"}
          </button>
        ) : null}
        <button type="button" className="mini" title="Remove component" aria-label={`Remove ${shared.type}`} onClick={() => run(`Remove ${shared.type}`, removeOps(shared)) && announce(`Removed ${shared.type}`)}>
          x
        </button>
        <MenuButton label={`${shared.type} actions`} entries={entries} onPick={pick} className="mini">
          ...
        </MenuButton>
      </div>
      <div id={bodyId} hidden={!open}>
        {schema === undefined ? (
          <div role="note" style={{ padding: "4px 10px" }}>
            <p style={{ margin: "0 0 4px" }}>Warning: no schema for {shared.type}. Its script is missing or has errors. The values below are kept as written.</p>
            {shared.comps[0]!.fields.map((f) => (
              <div className="prop one" key={f.key}>
                <span className="lbl">{f.key}</span>
                <span>{printValue(f.value)}</span>
              </div>
            ))}
          </div>
        ) : (
          <>
            {schema.fields.map((fs) => {
              const { value, mixed } = sharedValue(shared, fs);
              const changed = isChanged(shared, fs);
              return (
                <div className="prop cf" key={fs.key} data-field={fs.key}>
                  <span className="lbl" title={fs.tooltip ?? `${fs.key} (${fieldTypeName(fs.type)})`}>
                    <span className="glyph" aria-hidden="true">{fieldGlyph(fs.type)}</span>
                    <span>{fs.key}</span>
                    {changed ? <span className="sr"> (changed)</span> : null}
                  </span>
                  <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <FieldControl fs={fs} value={value} mixed={mixed} ctx={ctx} label={fs.key} onChange={(v) => setField(fs, v)} onGesture={gesture(fs)} />
                    </div>
                    {changed ? (
                      <button type="button" className="mini" title={`Reset ${fs.key} to ${printValue(fs.default)}`} aria-label={`Reset ${fs.key}`} onClick={() => run(`Reset ${shared.type}.${fs.key}`, resetOps(shared, [fs.key]))}>
                        o
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {unknown.map((k) => (
              <div role="note" key={`unknown-${k}`} style={{ padding: "2px 10px" }} className="dim">
                Warning: unknown field {k}; it is kept in the file.
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

const sameList = <T,>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The memoized section: it renders again only when its own component blocks, schema, field context or move flags changed.
 * Structural sharing keeps the blocks of a component the same objects while something else in the file is edited, so dragging a
 * node on the stage does not re-render every component section of the inspector.
 */
export const ComponentSection = memo(ComponentSectionImpl, (a, b) => a.schema === b.schema && a.ctx === b.ctx && a.canUp === b.canUp && a.canDown === b.canDown && a.shared.type === b.shared.type && sameList(a.shared.comps, b.shared.comps) && a.shared.at.length === b.shared.at.length && a.shared.at.every((x, i) => x.owner === b.shared.at[i]!.owner && x.id === b.shared.at[i]!.id && x.index === b.shared.at[i]!.index));