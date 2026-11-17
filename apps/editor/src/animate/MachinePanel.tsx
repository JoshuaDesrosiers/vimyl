import { useEditor } from "../app/context";
import { Seg } from "../theme/Seg";
import { useSignalValue } from "../theme/use-signal";
import { InputsPanel } from "./InputsPanel";
import { MachineGraph } from "./MachineGraph";
import { MachineList } from "./MachineList";
import type { MachineController } from "./machine-controller";
import { ANY, ENTRY } from "./machine-model";
import type { TimelineController } from "./timeline-controller";

/**
 * The State machine tab: a toolbar (machine, add a state, what the selection can do, Graph or List), then the graph or the
 * accessible list, with the inputs panel beside it.
 */
export function MachinePanel({ ctl, preview }: { ctl: MachineController; preview: TimelineController }) {
  const editor = useEditor();
  const machines = useSignalValue(ctl.machines);
  const m = useSignalValue(ctl.active);
  const sel = useSignalValue(ctl.selection);
  const view = useSignalValue(ctl.view);
  const problems = useSignalValue(ctl.problems);
  const connecting = useSignalValue(ctl.connectFrom);
  void useSignalValue(editor.animate.machine);
  const count = [...problems.nodes.values(), ...problems.edges.values()].reduce((n, l) => n + l.length, 0);
  const isState = sel?.kind === "node" && sel.id !== ENTRY && sel.id !== ANY;

  return (
    <div className="mp">
      <div className="mp-bar" role="toolbar" aria-label="State machine tools">
        <label className="tl-field">
          <span className="dim">Machine</span>
          <select className="inp" aria-label="Machine" value={m?.name ?? ""} disabled={machines.length === 0} onChange={(e) => ctl.open(e.target.value)} style={{ width: 150 }}>
            {machines.length === 0 ? <option value="">none</option> : null}
            {machines.map((x) => (
              <option key={x.name} value={x.name}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {m !== null ? (
          <>
            <button type="button" className="btn sm" onClick={() => ctl.addStateAt()}>
              + State
            </button>
            {isState ? (
              <>
                <button type="button" className="btn sm" onClick={() => ctl.askRename(sel.id)}>
                  Rename
                </button>
                <button type="button" className="btn sm" disabled={m.initials[0]?.name === sel.id} onClick={() => ctl.setInitial(sel.id)}>
                  Make initial
                </button>
                <button type="button" className="btn sm" disabled={m.states.length < 2} onClick={() => ctl.removeState(sel.id)}>
                  Delete state
                </button>
              </>
            ) : null}
            {sel?.kind === "node" ? (
              <button type="button" className="btn sm" aria-pressed={connecting === sel.id} title="Draw a transition from this node (T). Then move to the target and press Enter." onClick={() => (connecting === sel.id ? (ctl.connectFrom.value = null) : ctl.startConnect(sel.id))}>
                Transition from here
              </button>
            ) : null}
            {sel?.kind === "edge" ? (
              <>
                <button type="button" className="btn sm" onClick={() => (ctl.editing.value = sel.index)}>
                  Edit trigger
                </button>
                <button type="button" className="btn sm" onClick={() => ctl.reorder(sel.index, -1)}>
                  Earlier
                </button>
                <button type="button" className="btn sm" onClick={() => ctl.reorder(sel.index, 1)}>
                  Later
                </button>
                <button type="button" className="btn sm" onClick={() => ctl.removeTransition(sel.index)}>
                  Delete transition
                </button>
              </>
            ) : null}
            <span className="tl-sep" aria-hidden="true" />
            <Seg
              label="Machine view"
              options={[
                { value: "graph", label: "Graph", title: "Show the machine as a graph" },
                { value: "list", label: "List", title: "Show the machine as tables (an accessible alternative to the graph)" },
              ]}
              value={view}
              onChange={(v: "graph" | "list") => (ctl.view.value = v)}
            />
            <span className="dim tl-hint" aria-live="polite">
              {count > 0 ? `${count} problem${count === 1 ? "" : "s"}` : "no problems"}
            </span>
          </>
        ) : null}
      </div>
      <div className="mp-body">
        <div className="mp-main" role="region" aria-label={view === "graph" ? "State machine graph" : "State machine lists"} tabIndex={-1}>
          {view === "graph" ? <MachineGraph ctl={ctl} /> : <MachineList ctl={ctl} />}
        </div>
        <InputsPanel ctl={preview} />
      </div>
    </div>
  );
}
