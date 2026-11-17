import { useState } from "react";
import { printExpr, printValue, type FileNode, type MachineNode, type TimelineNode, type TransitionNode } from "@griddle/lang";
import { useEditor } from "../app/context";
import { Splitter } from "../theme/Splitter";
import { Tabs } from "../theme/Tabs";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { LIMITS } from "../layout/layout";

function trigger(t: TransitionNode): string {
  switch (t.trigger.kind) {
    case "when":
      return `when ${printExpr(t.trigger.expr)}`;
    case "on":
      return `on ${t.trigger.path.segments.join(".")}`;
    case "afterEnd":
      return "after end";
    case "afterMs":
      return `after ${t.trigger.ms} ms`;
  }
}

function Timelines({ file }: { file: FileNode }) {
  const list = file.decls.filter((d): d is TimelineNode => d.kind === "timeline");
  if (list.length === 0) return <p className="dim">No timelines.</p>;
  return (
    <div>
      {list.map((t) => (
        <section key={t.name} aria-label={`Timeline ${t.name}`} style={{ marginBottom: 12 }}>
          <h2 className="px" style={{ margin: "0 0 4px", color: "var(--acc)" }}>
            {t.name} <span className="muted">{t.frames}f at {t.fps} fps{t.loop ? ", loop" : ""}</span>
          </h2>
          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead className="sr">
              <tr><th>Track</th><th>Keys</th></tr>
            </thead>
            <tbody>
              {t.tracks.map((tr) => (
                <tr key={`${tr.node}.${tr.prop}`} style={{ borderBottom: "1px dashed rgba(255,255,255,.35)" }}>
                  <td style={{ padding: "2px 10px 2px 0", whiteSpace: "nowrap" }}>{tr.node}.{tr.prop}</td>
                  <td>{tr.keys.map((k) => `${k.frame}:${printValue(k.value)}`).join("  ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

function Machines({ file }: { file: FileNode }) {
  const list = file.decls.filter((d): d is MachineNode => d.kind === "machine");
  if (list.length === 0) return <p className="dim">No state machines.</p>;
  return (
    <div>
      {list.map((m) => (
        <section key={m.name} aria-label={`State machine ${m.name}`} style={{ marginBottom: 12 }}>
          <h2 className="px" style={{ margin: "0 0 4px", color: "var(--acc)" }}>
            {m.name} <span className="muted">initial {m.initials[0]?.name ?? "?"}</span>
          </h2>
          <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {m.states.map((s) => (
              <li key={s.name}>state {s.name}{s.plays.length > 0 ? <span className="dim"> plays {s.plays.map((p) => p.name).join(", ")}</span> : null}</li>
            ))}
            {m.transitions.map((t, i) => (
              <li key={i}>{t.from} {"->"} {t.to} <span className="dim">{trigger(t)}</span></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * The dock of Animate mode: Timeline and State machine tabs. It lists what the file declares (tracks and keys, states and
 * transitions) as text; the visual timeline and graph editors come with `editor-animate`. Its height is a keyboard-operable splitter.
 */
export function Dock() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const height = useSignalValue(editor.layout.dock);
  const file = useComputedValue(() => project.activeDoc.value?.file.value ?? null, [project]);
  const [tab, setTab] = useState("timeline");
  return (
    <section className="dock" aria-label="Animation dock" style={{ height }}>
      <Splitter label="Resize dock" orientation="horizontal" invert value={height} min={LIMITS.dock.min} max={LIMITS.dock.max} onChange={(v) => (editor.layout.dock.value = v)} />
      <div className="dock-h">
        <Tabs
          label="Dock"
          tabs={[
            { id: "timeline", label: "Timeline", panelId: "dock-panel", className: "dtab" },
            { id: "machine", label: "State machine", panelId: "dock-panel", className: "dtab" },
          ]}
          selected={tab}
          onSelect={setTab}
        />
      </div>
      <div id="dock-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="dock-body" tabIndex={0}>
        {file === null ? null : tab === "timeline" ? <Timelines file={file} /> : <Machines file={file} />}
      </div>
    </section>
  );
}
