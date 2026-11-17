import { Fragment, useState } from "react";
import { ANY_STATE } from "@griddle/lang";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import { ConditionEditor } from "./ConditionEditor";
import { MachineController } from "./machine-controller";
import { orderOf } from "./machine-model";

/**
 * The accessible alternative to the graph: the machine as two tables. States (initial, the timelines each plays, rename, delete) and
 * transitions (order, from, to, what fires it, move earlier or later, edit, delete), all editable with a keyboard or a screen reader,
 * plus a form to add a transition. It edits through the same controller as the graph, so the two always agree.
 */
export function MachineList({ ctl }: { ctl: MachineController }) {
  const editor = useEditor();
  const m = useSignalValue(ctl.active);
  const problems = useSignalValue(ctl.problems);
  const live = useSignalValue(editor.animate.live);
  const editing = useSignalValue(ctl.editing);
  const doc = useSignalValue(editor.doc);
  const file = doc?.file.value ?? null;
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  if (m === null) return <p className="dim mg-empty">This file has no state machines.</p>;
  const timelines = (file?.decls ?? []).flatMap((d) => (d.kind === "timeline" ? [d.name] : []));
  const state = live.get(m.name);
  const initial = m.initials[0]?.name;
  const fromValue = from === "" || (from !== ANY_STATE && !m.states.some((s) => s.name === from)) ? (m.states[0]?.name ?? "") : from;
  const toValue = to === "" || !m.states.some((s) => s.name === to) ? (m.states[0]?.name ?? "") : to;

  return (
    <div className="ml">
      <table className="ml-table" aria-label={`States of ${m.name}`}>
        <caption className="px">States</caption>
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Initial</th>
            <th scope="col">Plays</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {m.states.map((s) => {
            const probs = problems.nodes.get(s.name) ?? [];
            const free = timelines.filter((t) => !s.plays.some((p) => p.name === t));
            return (
              <tr key={s.name} aria-current={state?.state === s.name ? "true" : undefined} className={state?.state === s.name ? "now" : undefined}>
                <th scope="row">
                  {s.name}
                  {state?.state === s.name ? <span className="dim"> (active now)</span> : null}
                  {probs.map((p, i) => (
                    <span key={i} className={p.severity === "error" ? "err" : "warn"} role="note">
                      {" "}
                      {p.severity}: {p.message}
                    </span>
                  ))}
                </th>
                <td>
                  <button type="button" className="btn sm" aria-pressed={initial === s.name} aria-label={`${s.name} is the initial state`} disabled={initial === s.name} onClick={() => ctl.setInitial(s.name)}>
                    {initial === s.name ? "Initial" : "Make initial"}
                  </button>
                </td>
                <td>
                  <span className="ml-plays">
                    {s.plays.map((p) => (
                      <span key={p.name} className="ml-chip">
                        {p.name}
                        <button type="button" className="mini" aria-label={`Stop playing ${p.name} in ${s.name}`} onClick={() => ctl.setPlays(s.name, s.plays.filter((x) => x.name !== p.name).map((x) => x.name))}>
                          x
                        </button>
                      </span>
                    ))}
                    {free.length > 0 ? (
                      <select className="inp" aria-label={`Add a timeline to ${s.name}`} value="" onChange={(e) => e.target.value !== "" && ctl.setPlays(s.name, [...s.plays.map((x) => x.name), e.target.value])}>
                        <option value="">+ timeline</option>
                        {free.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </span>
                </td>
                <td>
                  <button type="button" className="btn sm" onClick={() => ctl.askRename(s.name)}>
                    Rename
                  </button>{" "}
                  <button type="button" className="btn sm" aria-label={`Delete state ${s.name}`} disabled={m.states.length < 2} onClick={() => ctl.removeState(s.name)}>
                    Delete
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" className="btn sm" onClick={() => ctl.addStateAt()}>
        + State
      </button>

      <table className="ml-table" aria-label={`Transitions of ${m.name}`}>
        <caption className="px">Transitions (the first that is true wins; triggers are tried before conditions, then delays)</caption>
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">From</th>
            <th scope="col">To</th>
            <th scope="col">Fires</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {m.transitions.map((t, i) => {
            const probs = problems.edges.get(i) ?? [];
            const label = MachineController.triggerLabel(t.trigger);
            return (
              <Fragment key={i}>
                <tr aria-current={state?.transition === i ? "true" : undefined} className={state?.transition === i ? "now" : undefined}>
                  <td>{orderOf(m, i)}</td>
                  <td>
                    <select className="inp" aria-label={`Transition ${i + 1} from`} value={t.from} onChange={(e) => ctl.setEnds(i, { from: e.target.value })}>
                      <option value={ANY_STATE}>any state</option>
                      {m.states.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select className="inp" aria-label={`Transition ${i + 1} to`} value={t.to} onChange={(e) => ctl.setEnds(i, { to: e.target.value })}>
                      {m.states.map((s) => (
                        <option key={s.name} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button type="button" className="btn sm" aria-expanded={editing === i} aria-label={`Edit what fires transition ${i + 1}: ${label}`} onClick={() => (ctl.editing.value = editing === i ? null : i)}>
                      {label}
                    </button>
                    {probs.map((p, k) => (
                      <span key={k} className={p.severity === "error" ? "err" : "warn"} role="note">
                        {" "}
                        {p.severity}: {p.message}
                      </span>
                    ))}
                  </td>
                  <td>
                    <button type="button" className="btn sm" aria-label={`Move transition ${i + 1} earlier`} onClick={() => ctl.reorder(i, -1)}>
                      Earlier
                    </button>{" "}
                    <button type="button" className="btn sm" aria-label={`Move transition ${i + 1} later`} onClick={() => ctl.reorder(i, 1)}>
                      Later
                    </button>{" "}
                    <button type="button" className="btn sm" aria-label={`Delete transition ${i + 1}`} onClick={() => ctl.removeTransition(i)}>
                      Delete
                    </button>
                  </td>
                </tr>
                {editing === i ? (
                  <tr>
                    <td colSpan={5}>
                      <ConditionEditor ctl={ctl} index={i} onClose={() => (ctl.editing.value = null)} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <div className="ml-add" role="group" aria-label="Add a transition">
        <label>
          <span className="dim">From </span>
          <select className="inp" value={fromValue} onChange={(e) => setFrom(e.target.value)}>
            <option value={ANY_STATE}>any state</option>
            {m.states.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="dim">To </span>
          <select className="inp" value={toValue} onChange={(e) => setTo(e.target.value)}>
            {m.states.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn sm" onClick={() => ctl.connect(fromValue === ANY_STATE ? "@any" : fromValue, toValue)}>
          Add transition
        </button>
      </div>
    </div>
  );
}
