import { useMemo } from "react";
import { Thumb } from "../paint/Thumb";
import { SIDES, SIDE_LABELS, defaultRule, maxMargin, ruleOf, sliceOp, withMargin } from "../paint/source-model";
import type { NineSliceRule } from "@griddle/render";
import { spriteNamed } from "../paint/pixels";
import { editSwatchOf } from "./swatch-edit";
import type { FileNode, SceneNode } from "@griddle/lang";
import { addComponent, newScriptComponent, renameSelected } from "../app/actions";
import { useEditor } from "../app/context";
import { addComponentEntries, NEW_SCRIPT_ID } from "../model/schemas";
import { findNode } from "../model/tree";
import { nodeGlyph, validateNodeId } from "../panels/hierarchy-model";
import { announce } from "../theme/announce";
import { MenuButton } from "../theme/MenuButton";
import { useSignalValue } from "../theme/use-signal";
import { ComponentSection } from "./ComponentSection";
import { FieldControl, type FieldContext } from "./FieldControl";
import { NumberField } from "./NumberField";
import { ALIGNS, BLENDS, setFrameOps, sharedFrame, spriteOfNode, DEFAULT_FONT, LOOK_SPECS, PROP_SPECS, setBlendOps, setOpacityOps, sharedOpacity, TEXT_SIZE_RANGE, TEXT_SPECS, bindText, fontNames, setTextSizeOps, sharedTextSize, nodeIdsOf, parseBind, prefabNames, setAxisOps, setTextOps, sharedAxis, sharedText, spriteNames, swatchesOf, viewModelNames, type PropSpec } from "./node-props";
import { canMove, sharedComponents, type Target } from "./multi";
import { useState } from "react";

/** The property rows the selected nodes have in common (their intersection by key). */
export function commonSpecs(nodes: readonly SceneNode[]): PropSpec[] {
  if (nodes.length === 0) return [];
  const [first, ...rest] = nodes;
  return PROP_SPECS[first!.nodeType].filter((s) => rest.every((n) => PROP_SPECS[n.nodeType].some((x) => x.key === s.key && x.kind === s.kind)));
}

function BindingRow({ owner, nodes }: { owner: string; nodes: readonly SceneNode[] }) {
  const editor = useEditor();
  const doc = useSignalValue(editor.doc)!;
  const node = nodes[0]!;
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const text = draft ?? bindText(node);
  const commit = () => {
    if (draft === null) return;
    const t = draft.trim();
    if (t === "") {
      setDraft(null);
      doc.run("Clear binding", nodes.map((n) => ({ t: "setBind" as const, node: { owner, id: n.id }, bind: null })));
      return;
    }
    const r = parseBind(node.nodeType as "text" | "progress", t);
    if (!r.ok) {
      setError(r.message);
      announce(`Binding is not valid: ${r.message}`);
      return;
    }
    setError(null);
    setDraft(null);
    doc.run("Set binding", nodes.map((n) => ({ t: "setBind" as const, node: { owner, id: n.id }, bind: r.expr })));
  };
  const same = nodes.every((n) => bindText(n) === bindText(node));
  return (
    <div>
      <div className="prop one">
        <span className="lbl">
          <span className="glyph" aria-hidden="true">$</span>
          <span>bind</span>
        </span>
        <input
          className={`inp${same ? "" : " mixed"}`}
          aria-label="Data binding expression"
          aria-invalid={error !== null}
          placeholder={same ? "Player.hp / 100" : "\u2014"}
          value={same ? text : (draft ?? "")}
          onChange={(e) => {
            setDraft(e.currentTarget.value);
            setError(null);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            else if (e.key === "Escape") {
              setDraft(null);
              setError(null);
            }
          }}
        />
      </div>
      {error !== null ? (
        <div role="alert" style={{ padding: "0 10px", color: "var(--acc-pink)" }}>
          Error: {error}
        </div>
      ) : null}
    </div>
  );
}

function PropRowControl({ spec, owner, nodes, ctx, file }: { spec: PropSpec; owner: string; nodes: readonly SceneNode[]; ctx: FieldContext; file: FileNode }) {
  const editor = useEditor();
  const doc = useSignalValue(editor.doc)!;
  const key = `prop:${owner}:${nodes.map((n) => n.id).join(",")}:${spec.key}`;
  const run = (label: string, ops: Parameters<typeof doc.run>[1]) => doc.run(label, ops, { coalesce: key });
  const gesture = (phase: "start" | "end") => (phase === "start" ? doc.history.beginGesture(key) : doc.history.endGesture());
  let control;
  switch (spec.kind) {
    case "vec": {
      const [a, b] = spec.axes!;
      if (spec.key === "size" && (nodes[0]!.nodeType === "rect" || nodes[0]!.nodeType === "nineslice")) {
        // A rect or nine-slice can be sized by its text (`size fit pad=X,Y`): a button that grows with its bound label.
        const fit = nodes.every((n) => n.props.size?.t === "ident");
        const toggle = (
          <label className="fit-tog" title="Size to the text inside (a button that grows with its label)">
            <input
              type="checkbox"
              className="chk"
              checked={fit}
              onChange={(e) =>
                run(
                  e.currentTarget.checked ? "Size to text" : "Fixed size",
                  nodes.flatMap((n) => [
                    { t: "setProp" as const, node: { owner, id: n.id }, key: "size", value: e.currentTarget.checked ? ({ t: "ident", v: "fit" } as const) : ({ t: "vec", x: 32, y: 16 } as const) },
                    { t: "setProp" as const, node: { owner, id: n.id }, key: "pad", value: e.currentTarget.checked ? ({ t: "vec", x: 4, y: 2 } as const) : null },
                  ]),
                )
              }
            />
            fit text
          </label>
        );
        control = fit ? (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 6, alignItems: "center" }}>
            <NumberField label="padding x" prefix="px" int min={0} value={sharedAxis(nodes, "pad", 0)} step={1} onChange={(n) => run("Set padding", setAxisOps(owner, nodes, "pad", 0, n))} onGesture={gesture} />
            <NumberField label="padding y" prefix="py" int min={0} value={sharedAxis(nodes, "pad", 1)} step={1} onChange={(n) => run("Set padding", setAxisOps(owner, nodes, "pad", 1, n))} onGesture={gesture} />
            {toggle}
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 6, alignItems: "center" }}>
            <NumberField label={`${spec.label} ${a}`} prefix={a} int value={sharedAxis(nodes, spec.key, 0)} step={1} min={1} onChange={(n) => run(`Set ${spec.label}`, setAxisOps(owner, nodes, spec.key, 0, n))} onGesture={gesture} />
            <NumberField label={`${spec.label} ${b}`} prefix={b} int value={sharedAxis(nodes, spec.key, 1)} step={1} min={1} onChange={(n) => run(`Set ${spec.label}`, setAxisOps(owner, nodes, spec.key, 1, n))} onGesture={gesture} />
            {toggle}
          </div>
        );
        break;
      }
      control = (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <NumberField label={`${spec.label} ${a}`} prefix={a} int value={sharedAxis(nodes, spec.key, 0)} step={1} min={spec.key === "size" ? 1 : undefined} onChange={(n) => run(`Set ${spec.label}`, setAxisOps(owner, nodes, spec.key, 0, n))} onGesture={gesture} />
          <NumberField label={`${spec.label} ${b}`} prefix={b} int value={sharedAxis(nodes, spec.key, 1)} step={1} min={spec.key === "size" ? 1 : undefined} onChange={(n) => run(`Set ${spec.label}`, setAxisOps(owner, nodes, spec.key, 1, n))} onGesture={gesture} />
        </div>
      );
      break;
    }
    case "str": {
      const v = sharedText(nodes, spec.key);
      control = <input className={`inp${v === null ? " mixed" : ""}`} aria-label={spec.label} placeholder={v === null ? "\u2014" : undefined} value={v ?? ""} onChange={(e) => run(`Set ${spec.label}`, setTextOps(owner, nodes, spec.key, "str", e.currentTarget.value))} />;
      break;
    }
    case "char": {
      const v = sharedText(nodes, spec.key);
      control = (
        <FieldControl
          fs={{ key: spec.key, type: "color", default: { t: "ident", v: "" } }}
          value={{ t: "ident", v: v ?? "" }}
          mixed={v === null}
          ctx={ctx}
          label={spec.label}
          onChange={(val) => run(`Set ${spec.label}`, setTextOps(owner, nodes, spec.key, "char", val.t === "ident" ? val.v : ""))}
        />
      );
      break;
    }
    case "sprite": {
      const v = sharedText(nodes, spec.key);
      control = (
        <FieldControl
          fs={{ key: spec.key, type: "enum", options: spriteNames(file), default: { t: "ident", v: "" } }}
          value={{ t: "ident", v: v ?? "" }}
          mixed={v === null}
          ctx={ctx}
          label={spec.label}
          onChange={(val) => run(`Set ${spec.label}`, setTextOps(owner, nodes, spec.key, "sprite", val.t === "ident" ? val.v : ""))}
        />
      );
      break;
    }
    case "font": {
      const v = sharedText(nodes, spec.key);
      const names = fontNames(file);
      // A name the file does not declare (a stale `font=`) stays selectable so the select shows what the file says.
      const shown = v === null ? null : v === "" ? DEFAULT_FONT : v;
      control = (
        <select className={`inp${v === null ? " mixed" : ""}`} aria-label="Font" value={shown ?? "\u0000mixed"} onChange={(e) => run("Set font", setTextOps(owner, nodes, "font", "font", e.currentTarget.value))}>
          {v === null ? <option value={"\u0000mixed"} disabled>{"\u2014"}</option> : null}
          {shown !== null && !names.includes(shown) ? <option value={shown}>{`${shown} (missing)`}</option> : null}
          {names.map((f) => (
            <option key={f} value={f}>{f === DEFAULT_FONT ? `${f} (default)` : f}</option>
          ))}
        </select>
      );
      break;
    }
    case "textsize": {
      control = (
        <NumberField
          label="Size"
          prefix="#"
          int
          min={TEXT_SIZE_RANGE.min}
          max={TEXT_SIZE_RANGE.max}
          step={1}
          title="Glyph scale: whole numbers only, so text stays crisp"
          value={sharedTextSize(nodes)}
          onChange={(n) => run("Set text size", setTextSizeOps(owner, nodes, n))}
          onGesture={gesture}
        />
      );
      break;
    }
    case "frame": {
      const f = sharedFrame(nodes);
      const sprite = spriteNamed(file, spriteOfNode(nodes[0]!));
      const count = sprite?.frames.length ?? 1;
      control =
        sprite !== null && count > 1 && nodes.every((n) => spriteOfNode(n) === sprite.name) ? (
          <div className="frame-pick" role="group" aria-label="Frame">
            {sprite.frames.map((_, i) => (
              <button key={i} type="button" className="frame-opt" aria-pressed={f === i} aria-label={`Frame ${i + 1} of ${count}`} title={`Frame ${i + 1}`} onClick={() => run("Set frame", setFrameOps(owner, nodes, i))}>
                <Thumb file={file} sprite={sprite} frame={i} size={28} />
              </button>
            ))}
          </div>
        ) : (
          <NumberField label="Frame" prefix="#" int min={0} max={Math.max(0, count - 1)} step={1} value={f} onChange={(n) => run("Set frame", setFrameOps(owner, nodes, n))} onGesture={gesture} />
        );
      break;
    }
    case "opacity": {
      const o = sharedOpacity(nodes);
      control = (
        <NumberField
          label="Opacity"
          prefix="%"
          int
          min={0}
          max={100}
          step={5}
          title="Opacity in percent; children are multiplied by it"
          value={o === null ? null : Math.round(o * 100)}
          onChange={(n) => run("Set opacity", setOpacityOps(owner, nodes, n / 100))}
          onGesture={gesture}
        />
      );
      break;
    }
    case "blend": {
      const v = sharedText(nodes, "blend");
      control = (
        <select className={`inp${v === null ? " mixed" : ""}`} aria-label="Blend mode" value={v === null ? "\u0000mixed" : v === "" ? "normal" : v} onChange={(e) => run("Set blend mode", setBlendOps(owner, nodes, e.currentTarget.value))}>
          {v === null ? <option value={"\u0000mixed"} disabled>{"—"}</option> : null}
          {BLENDS.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
      );
      break;
    }
    case "align": {
      const v = sharedText(nodes, spec.key);
      control = (
        <select className={`inp${v === null ? " mixed" : ""}`} aria-label={spec.label} value={v ?? "\u0000mixed"} onChange={(e) => run(`Set ${spec.label}`, setTextOps(owner, nodes, spec.key, "align", e.currentTarget.value))}>
          {v === null ? <option value={"\u0000mixed"} disabled>{"\u2014"}</option> : null}
          <option value="">(default)</option>
          {ALIGNS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
      );
      break;
    }
  }
  return (
    <div className="prop one" data-prop={spec.key}>
      <span className="lbl">{spec.label}</span>
      {control}
    </div>
  );
}

/**
 * The Nine-slice section of a nine-slice node: the margins and the fill of its sprite's rule (shared by every node that draws the
 * sprite), or a button that adds a rule. Each edit is one undo step; a run of quick edits of one field merges.
 */
function NineSliceSection({ node, file }: { node: SceneNode; file: FileNode }) {
  const editor = useEditor();
  const name = spriteOfNode(node);
  const sprite = spriteNamed(file, name);
  const rule = ruleOf(file, name);
  if (sprite === null) return null;
  const apply = (label: string, next: NineSliceRule, coalesce?: string) => {
    const op = sliceOp(file, name, next);
    if (op !== null) editor.doc.peek()?.run(label, [op], coalesce === undefined ? undefined : { coalesce });
  };
  return (
    <details className="sec" open aria-label="Nine-slice">
      <summary>
        <span className="px">Nine-slice</span>
        <span className="dim">{name}</span>
      </summary>
      <div className="sec-body">
        {rule === null ? (
          <div className="prop one">
            <span className="lbl">rule</span>
            <button type="button" className="btn sm" onClick={() => apply("Add nine-slice rule", defaultRule(sprite.width, sprite.height))}>
              + Add margins
            </button>
          </div>
        ) : (
          <>
            {SIDES.map((side) => (
              <div key={side} className="prop one" data-prop={side}>
                <span className="lbl">{side}</span>
                <NumberField
                  label={SIDE_LABELS[side]}
                  prefix="px"
                  int
                  min={0}
                  max={maxMargin(rule, side, sprite.width, sprite.height)}
                  step={1}
                  value={rule[side]}
                  onChange={(v) => apply(`Set ${side} margin`, withMargin(rule, side, v, sprite.width, sprite.height), `slice:${name}:${side}`)}
                />
              </div>
            ))}
            <div className="prop one" data-prop="fill-mode">
              <span className="lbl">fill</span>
              <select className="inp" aria-label="Nine-slice fill" value={rule.tile ? "tile" : "stretch"} onChange={(e) => apply("Set nine-slice fill", { ...rule, tile: e.currentTarget.value === "tile" })}>
                <option value="stretch">stretch</option>
                <option value="tile">tile</option>
              </select>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

/**
 * The inspector for a selection of nodes or a prefab: header, transform and the properties of the node form, the
 * data binding, then the components (generated from their schemas) and the Add component menu.
 */
export function NodeInspector({ targets, file }: { targets: readonly Target[]; file: FileNode }) {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const registry = useSignalValue(project.registry);
  const doc = useSignalValue(editor.doc)!;
  const nodes = useMemo(() => targets.flatMap((t) => (t.id === null ? [] : [findNode(file, { owner: t.owner, id: t.id })].filter((n): n is SceneNode => n !== null))), [targets, file]);
  const isPrefab = targets.length === 1 && targets[0]!.id === null;
  const owner = targets[0]!.owner;
  const shared = useMemo(() => sharedComponents(file, targets), [file, targets]);
  const specs = useMemo(() => (isPrefab ? [] : commonSpecs(nodes)), [isPrefab, nodes]);
  // The reference pickers need names and palette colors, not the file: the context is the same object until one of those changes.
  const ctxKey = JSON.stringify([nodeIdsOf(file, owner), prefabNames(file), viewModelNames(file), [...project.assets.peek().keys()], swatchesOf(file)]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ctx: FieldContext = useMemo(() => ({ nodes: nodeIdsOf(file, owner), prefabs: prefabNames(file), viewModels: viewModelNames(file), assets: [...project.assets.peek().keys()], swatches: swatchesOf(file), editSwatch: editSwatchOf(doc) }), [ctxKey]);
  const bindable = nodes.length > 0 && nodes.every((n) => n.nodeType === "text" || n.nodeType === "progress");
  const hideTypes = useMemo(() => new Set(shared.map((s) => s.type)), [shared]);
  const entries = useMemo(() => addComponentEntries(registry, hideTypes), [registry, hideTypes]);
  const single = nodes.length === 1 ? nodes[0]! : null;
  const kind = single !== null ? single.nodeType : isPrefab ? "prefab" : "mixed";

  const [idDraft, setIdDraft] = useState<string | null>(null);
  const [idError, setIdError] = useState<string | null>(null);
  const commitId = () => {
    if (single === null || idDraft === null) return;
    const bad = validateNodeId(file, idDraft, single.id);
    if (bad !== null) {
      setIdError(bad);
      announce(`Id is not valid: ${bad}`);
      return;
    }
    setIdError(null);
    const to = idDraft;
    setIdDraft(null);
    if (to !== single.id && doc.run("Rename node", [{ t: "renameNode", node: { owner, id: single.id }, to }])) {
      project.selection.set([{ kind: "node", owner, id: to }]);
      announce(`Renamed ${single.id} to ${to}`);
    }
  };

  const onPick = (type: string) => {
    if (type === NEW_SCRIPT_ID) newScriptComponent(editor, targets[0] ?? null);
    else addComponent(editor, targets, type);
  };

  return (
    <div data-testid="node-inspector">
      <div className="ins-h">
        <span className="glyph" aria-hidden="true">{single !== null ? nodeGlyph(single.nodeType) : isPrefab ? "P" : "#"}</span>
        <span className="px">{single !== null ? `${single.nodeType}` : isPrefab ? "prefab" : `${targets.length} selected`}</span>
        {single !== null ? (
          <input
            className="inp"
            style={{ flex: 2 }}
            aria-label="Node id"
            aria-invalid={idError !== null}
            value={idDraft ?? single.id}
            onChange={(e) => {
              setIdDraft(e.currentTarget.value);
              setIdError(null);
            }}
            onBlur={commitId}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitId();
              else if (e.key === "Escape") {
                setIdDraft(null);
                setIdError(null);
              } else if (e.key === "F2") renameSelected(editor);
            }}
          />
        ) : isPrefab ? (
          <span>{owner}</span>
        ) : (
          <span className="dim">{kind}</span>
        )}
      </div>
      {idError !== null ? (
        <div role="alert" style={{ padding: "2px 10px", color: "var(--acc-pink)" }}>
          Error: {idError}
        </div>
      ) : null}

      {specs.length > 0 ? (
        <details className="sec" open aria-label="Transform and properties">
          <summary>
            <span className="px">Properties</span>
          </summary>
          <div className="sec-body">
            {specs.map((s) => (
              <PropRowControl key={s.key} spec={s} owner={owner} nodes={nodes} ctx={ctx} file={file} />
            ))}
          </div>
        </details>
      ) : null}

      {nodes.length > 0 && nodes.every((n) => n.nodeType === "text") ? (
        <details className="sec" open aria-label="Text">
          <summary>
            <span className="px">Text</span>
          </summary>
          <div className="sec-body">
            {TEXT_SPECS.map((s) => (
              <PropRowControl key={s.key} spec={s} owner={owner} nodes={nodes} ctx={ctx} file={file} />
            ))}
          </div>
        </details>
      ) : null}

      {nodes.length === 1 && nodes[0]!.nodeType === "nineslice" ? <NineSliceSection node={nodes[0]!} file={file} /> : null}

      {nodes.length > 0 && nodes.every((n) => n.nodeType !== "camera") ? (
        <details className="sec" open aria-label="Look">
          <summary>
            <span className="px">Look</span>
          </summary>
          <div className="sec-body">
            {LOOK_SPECS.map((s) => (
              <PropRowControl key={s.key} spec={s} owner={owner} nodes={nodes} ctx={ctx} file={file} />
            ))}
            {nodes.every((n) => n.nodeType === "rect" || n.nodeType === "nineslice") ? (
              <div className="prop one" data-prop="clip">
                <span className="lbl">clip</span>
                <label className="fit-tog" title="Clip children to this node's box (a clipping mask)">
                  <input
                    type="checkbox"
                    className="chk"
                    checked={nodes.every((n) => n.props.clip?.t === "bool" && n.props.clip.v)}
                    onChange={(e) => {
                      const on = e.currentTarget.checked;
                      editor.doc.peek()?.run(on ? "Clip children" : "Stop clipping", nodes.map((n) => ({ t: "setProp" as const, node: { owner, id: n.id }, key: "clip", value: on ? ({ t: "bool", v: true } as const) : null })));
                    }}
                  />
                  children
                </label>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {bindable ? (
        <details className="sec" open aria-label="Data binding">
          <summary>
            <span className="px">Data binding</span>
          </summary>
          <div className="sec-body">
            <BindingRow owner={owner} nodes={nodes} />
          </div>
        </details>
      ) : null}

      <div className="comps-h">
        <span className="px">Components</span>
        <span className="dim">{shared.length}</span>
      </div>
      {shared.map((s) => (
        <ComponentSection key={s.type} shared={s} schema={registry.get(s.type)} ctx={ctx} canUp={canMove(file, s, -1)} canDown={canMove(file, s, 1)} />
      ))}
      <div className="add-wrap">
        <MenuButton label="Add component" entries={entries} searchable placement="above" className="btn" onPick={onPick}>
          + Add component
        </MenuButton>
      </div>
    </div>
  );
}
