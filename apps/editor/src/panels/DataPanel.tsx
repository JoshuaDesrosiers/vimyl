import "../theme/categories.css";
import { memo, useCallback, useMemo } from "react";
import type { ViewModelNode, ViewModelPropNode, ViewModelPropType } from "@griddle/lang";
import { useEditor } from "../app/context";
import type { Editor } from "../app/editor";
import type { DataValue } from "../app/live-data";
import { NumberField } from "../inspector/NumberField";
import { announce } from "../theme/announce";
import { Button } from "../theme/Button";
import type { MenuEntry } from "../theme/Menu";
import { MenuButton } from "../theme/MenuButton";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { PROP_TYPES, parseValue, pathOf, plain, planAddProp, planAddViewModel, planDeleteProp, planRenameProp, planSetValue, stepFor, typeClass, validatePropName, validateViewModelName } from "./data-model";

const TYPE_MENU: MenuEntry[] = PROP_TYPES.map((t) => ({ kind: "item" as const, id: t, label: t }));
const ROW_MENU: MenuEntry[] = [
  { kind: "item", id: "rename", label: "Rename…" },
  { kind: "item", id: "delete", label: "Delete" },
];

interface RowProps {
  editor: Editor;
  vm: string;
  prop: ViewModelPropNode;
  /** The live value while playing, or `undefined`. */
  live: DataValue | undefined;
  playing: boolean;
}

/** One property: its type (named and colored), its name and a control that fits the type. */
const PropRow = memo(function PropRow({ editor, vm, prop, live, playing }: RowProps) {
  const doc = editor.doc.peek()!;
  const path = pathOf(vm, prop.name);
  const current = live ?? plain(prop);
  const key = `data:${path}`;

  const edit = useCallback(
    (raw: string | number | boolean) => {
      if (editor.live.active.peek()) {
        const v = parseValue(prop, raw);
        if (v !== null && v.t !== "list" && v.t !== "vec" && v.t !== "ident") editor.live.set(path, v.v);
        return;
      }
      const op = planSetValue(doc.file.peek(), vm, prop.name, raw);
      if (op !== null) doc.run(`Set ${path}`, [op], { coalesce: key });
    },
    [editor, doc, prop, vm, path, key],
  );
  const gesture = useCallback(
    (phase: "start" | "end") => {
      if (phase === "start") doc.history.beginGesture(key);
      else doc.history.endGesture();
    },
    [doc, key],
  );

  const rename = () => {
    editor.ask({
      title: "Rename property",
      label: `Name (every use of ${path} is updated)`,
      initial: prop.name,
      confirm: "Rename",
      validate: (v) => {
        const d = editor.doc.peek()!.file.peek().decls.find((x): x is ViewModelNode => x.kind === "viewmodel" && x.name === vm);
        return d === undefined ? "view model not found" : validatePropName(d, v, prop.name);
      },
      onSubmit: (to) => {
        const op = planRenameProp(doc.file.peek(), vm, prop.name, to);
        if (op !== null && doc.run("Rename property", [op])) announce(`Renamed ${path} to ${vm}.${to}`);
      },
    });
  };
  const remove = () => {
    const plan = planDeleteProp(doc.file.peek(), vm, prop.name);
    if (plan === null) return;
    const run = () => {
      if (doc.run("Delete property", [plan.op])) announce(`Deleted ${path}`);
    };
    if (plan.usages === 0) run();
    else
      editor.confirm({
        title: "Delete property",
        message: `${path} is used in ${plan.usages} ${plan.usages === 1 ? "place" : "places"}. They will report an unknown path until you change them. Delete it anyway?`,
        confirm: "Delete",
        onConfirm: run,
      });
  };

  let control;
  switch (prop.type) {
    case "number": {
      const n = typeof current === "number" ? current : 0;
      const step = stepFor(prop);
      control =
        prop.range !== null ? (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 56px", gap: 6, alignItems: "center" }}>
            <input
              type="range"
              aria-label={`${prop.name} slider`}
              min={prop.range.min}
              max={prop.range.max}
              step={step}
              value={n}
              onPointerDown={() => gesture("start")}
              onPointerUp={() => gesture("end")}
              onKeyUp={() => gesture("end")}
              onChange={(e) => edit(e.currentTarget.valueAsNumber)}
            />
            <NumberField label={prop.name} value={n} min={prop.range.min} max={prop.range.max} step={step} onChange={edit} onGesture={gesture} />
          </div>
        ) : (
          <NumberField label={prop.name} value={n} step={step} prefix="#" onChange={edit} onGesture={gesture} />
        );
      break;
    }
    case "text":
      control = <input className="inp" aria-label={prop.name} value={String(current ?? "")} onChange={(e) => edit(e.currentTarget.value)} />;
      break;
    case "bool":
      control = <input className="chk" type="checkbox" aria-label={prop.name} checked={current === true} onChange={(e) => edit(e.currentTarget.checked)} />;
      break;
    case "trigger":
      control = (
        <Button small disabled={!playing} title={playing ? `Fire ${path}` : "Play the scene to fire triggers"} onClick={() => editor.live.fire(path)} aria-label={`Fire ${prop.name}`}>
          Fire
        </Button>
      );
      break;
  }

  return (
    <div className="vm-row" data-prop={prop.name}>
      <span className={`type ${typeClass(prop.type)}`}>{prop.type}</span>
      <span title={path} style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{prop.name}</span>
      {control}
      <MenuButton label={`${prop.name} actions`} entries={ROW_MENU} className="btn sm" placement="below" onPick={(id) => (id === "rename" ? rename() : remove())}>
        ...
      </MenuButton>
    </div>
  );
});

/**
 * The Data section: every view model with its properties and a typed control per property (text input, range slider with a
 * number input, number input, checkbox, Fire button for triggers).
 *
 * - Stopped: edits change the stored default of the property in the document (undoable; a slider drag is one step).
 * - Playing: edits go straight to the running scene, and values a script changes show here at once.
 * - Add, rename (every binding, condition and trigger that uses the property follows) and delete properties.
 */
export function DataPanel() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const vms = useComputedValue(() => project.activeDoc.value?.file.value.decls.filter((d): d is ViewModelNode => d.kind === "viewmodel") ?? [], [project]);
  const playing = useSignalValue(editor.live.active);
  const values = useSignalValue(editor.live.values);
  const doc = useSignalValue(editor.doc);

  const addProp = (vm: string, type: ViewModelPropType) => {
    if (doc === null) return;
    const plan = planAddProp(doc.file.peek(), vm, type);
    if (plan !== null && doc.run("Add property", [plan.op])) announce(`Added ${vm}.${plan.name}`);
  };
  const addVm = () => {
    if (doc === null) return;
    editor.ask({
      title: "New view model",
      label: "Name",
      confirm: "Create",
      validate: (v) => validateViewModelName(doc.file.peek(), v),
      onSubmit: (name) => {
        if (doc.run("Add view model", [planAddViewModel(doc.file.peek(), name)])) announce(`Added view model ${name}`);
      },
    });
  };
  const summary = useMemo(() => `${vms.length} ${vms.length === 1 ? "view model" : "view models"}`, [vms.length]);

  return (
    <section className="sec side-sec">
      <h2 className="sec-h" data-k="data">
        Data <span className="meta">{summary}</span>
        <button type="button" className="sec-act" aria-label="New view model" title="New view model" onClick={addVm} disabled={doc === null}>
          +
        </button>
      </h2>
      <div className="sec-body">
        {vms.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No view models yet.</p> : null}
        {vms.map((vm) => (
          <div key={vm.name} role="group" aria-label={`View model ${vm.name}`}>
            <div className="vm-head">
              <span className="px">{vm.name}</span>
              <span style={{ marginLeft: "auto" }}>
                <MenuButton label={`Add property to ${vm.name}`} entries={TYPE_MENU} onPick={(t) => addProp(vm.name, t as ViewModelPropType)}>
                  + Prop
                </MenuButton>
              </span>
            </div>
            {vm.props.map((p) => (
              <PropRow key={p.name} editor={editor} vm={vm.name} prop={p} live={values.get(pathOf(vm.name, p.name))} playing={playing} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
