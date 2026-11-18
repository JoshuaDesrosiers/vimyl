import "../theme/categories.css";
import { useEffect, useState } from "react";
import type { ViewModelNode } from "@griddle/lang";
import { printValue } from "@griddle/lang";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import type { TimelineController } from "./timeline-controller";

function show(v: number | string | boolean | undefined): string {
  if (v === undefined) return "";
  return typeof v === "string" ? JSON.stringify(v) : String(v);
}

/**
 * The inputs side panel of the machine tab: every view model property with the value the running preview (or the game) has, and a
 * Fire button for each trigger. Values you edit in the Data panel reach the preview at once. Without a preview it shows the defaults,
 * and Fire is off.
 */
export function InputsPanel({ ctl }: { ctl: TimelineController }) {
  const editor = useEditor();
  const doc = useSignalValue(editor.doc);
  const preview = useSignalValue(editor.animate.preview);
  const liveOn = useSignalValue(editor.live.active);
  const liveValues = useSignalValue(editor.live.values);
  const file = doc?.file.value ?? null;
  const [, tick] = useState(0);
  // The preview's scene changes without the document changing: look again a few times a second while it runs.
  useEffect(() => {
    if (preview !== "machine") return;
    const id = window.setInterval(() => tick((n) => n + 1), 150);
    return () => window.clearInterval(id);
  }, [preview]);
  const vms = (file?.decls ?? []).filter((d): d is ViewModelNode => d.kind === "viewmodel");
  const scene = preview === "machine" ? editor.stage.peek()?.host.player?.scene : undefined;
  const canFire = preview === "machine" || liveOn;
  return (
    <div className="inputs" role="group" aria-label="Inputs" tabIndex={0}>
      <h3 className="px">Inputs</h3>
      {vms.length === 0 ? <p className="dim">No view models.</p> : null}
      {vms.map((vm) => (
        <section key={vm.name} aria-label={`View model ${vm.name}`}>
          <h4 className="px muted">{vm.name}</h4>
          <ul role="list" className="inputs-list">
            {vm.props.map((p) => {
              const path = `${vm.name}.${p.name}`;
              const value = liveOn ? liveValues.get(path) : scene?.viewModels.get(vm.name)?.get(p.name);
              return (
                <li key={p.name}>
                  <span className={`t-${p.type}`}>{p.name}</span> <span className="dim">{p.type}</span>
                  {p.type === "trigger" ? (
                    <button type="button" className="btn sm" disabled={!canFire} title={canFire ? `Fire ${path}` : "Start the preview or play to fire a trigger"} aria-label={`Fire ${path}`} onClick={() => (liveOn ? editor.live.fire(path) : ctl.fire(path))}>
                      Fire
                    </button>
                  ) : (
                    <span className="inputs-value" aria-label={`${path} is ${show(value as number | string | boolean | undefined) || (p.default === null ? "unset" : printValue(p.default))}`}>
                      {value !== undefined ? show(value as number | string | boolean) : p.default === null ? "" : printValue(p.default)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
