import { useMemo } from "react";
import { newScriptComponent } from "../app/actions";
import { useEditor } from "../app/context";
import { loadable, useLoaded } from "../theme/loadable";

/** The Import control is not on the path of the first frame: it loads when the browser is idle. */
export const importControlsChunk = loadable(() => import("../import/ImportControls"));
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { animRows, assetRows, scriptRows } from "./lists";

/** The Scripts section: the project's component scripts and how often each is used. */
export function ScriptsPanel() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const rows = useComputedValue(() => {
    const doc = project.activeDoc.value;
    if (doc === null) return [];
    return scriptRows(doc.file.value, project.registry.value, new Set(project.scripts.value.keys()));
  }, [project]);
  const doc = useSignalValue(editor.doc);
  const dirty = useComputedValue(() => [...project.scripts.value.values()].filter((s) => s.text !== s.saved).map((s) => s.path).join("|"), [project]);
  return (
    <details className="sec" open>
      <summary>
        Scripts <span className="meta">{rows.length} {rows.length === 1 ? "file" : "files"}</span>
      </summary>
      <div className="sec-body">
        <div className="vm-head">
          <button type="button" className="btn sm" disabled={doc === null} onClick={() => newScriptComponent(editor, null)}>
            + New script component
          </button>
        </div>
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={r.path} className="row" style={{ cursor: "default" }}>
              <span className="glyph" aria-hidden="true">{"{}"}</span>
              <span title={r.path}>
                {r.components.length > 0 ? r.components.join(", ") : r.file.replace(/^scripts\//, "")}
                {dirty.split("|").includes(r.file) ? <span className="dim"> (edited)</span> : null}
              </span>
              <span className="tail">{r.missing ? "missing file" : `used ${r.used}x`}</span>
            </li>
          ))}
        </ul>
        {rows.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No scripts. Components you write in TypeScript appear here.</p> : null}
      </div>
    </details>
  );
}

/** The Animations section: timelines and state machines. */
export function AnimationsPanel() {
  const editor = useEditor();
  const project = useSignalValue(editor.project);
  const rows = useComputedValue(() => {
    const doc = project.activeDoc.value;
    return doc === null ? [] : animRows(doc.file.value);
  }, [project]);
  const timelines = rows.filter((r) => r.kind === "timeline").length;
  const machines = rows.length - timelines;
  return (
    <details className="sec">
      <summary>
        Animations <span className="meta">{timelines} + {machines}</span>
      </summary>
      <div className="sec-body">
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={`${r.kind}:${r.name}`} className="row" style={{ cursor: "default" }}>
              <span className="glyph" aria-hidden="true">{r.kind === "timeline" ? ">" : "o"}</span>
              <span>{r.name}</span>
              <span className="tail">{r.kind} {r.detail}</span>
            </li>
          ))}
        </ul>
        {rows.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No timelines or machines.</p> : null}
      </div>
    </details>
  );
}

/** The Assets section: prefabs first, then palettes, sprites, nine-slice rules and imported files. Choosing a prefab edits it. */
export function AssetsPanel() {
  const editor = useEditor();
  const importControls = useLoaded(importControlsChunk);
  const project = useSignalValue(editor.project);
  const rows = useComputedValue(() => {
    const doc = project.activeDoc.value;
    return doc === null ? [] : assetRows(doc.file.value, project.assets.value.keys());
  }, [project]);
  const scope = useSignalValue(project.activeOwner);
  const key = (r: (typeof rows)[number]) => `${r.kind}:${r.name}`;
  const sorted = useMemo(() => rows, [rows]);
  return (
    <details className="sec" open>
      <summary>
        Assets <span className="meta">{rows.length}</span>
      </summary>
      <div className="sec-body">
        {importControls !== null ? <importControls.ImportControls /> : null}
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {sorted.map((r) => {
            const editable = r.kind === "prefab";
            const on = editable && scope === r.name;
            return (
              <li key={key(r)}>
                {editable ? (
                  <button
                    type="button"
                    className="row"
                    aria-pressed={on}
                    title={`Edit prefab ${r.name}`}
                    onClick={() => {
                      project.scope.value = on ? null : r.name;
                      project.selection.set(on ? [] : [{ kind: "prefab", name: r.name }]);
                    }}
                    style={on ? { background: "#fff", color: "#000" } : undefined}
                  >
                    <span className="glyph" aria-hidden="true">P</span>
                    <span>{r.name}</span>
                    <span className="tail">prefab, {r.detail}</span>
                  </button>
                ) : (
                  <div className="row" style={{ cursor: "default" }}>
                    <span className="glyph" aria-hidden="true">{r.kind === "palette" ? "*" : r.kind === "sprite" ? "S" : r.kind === "nineslice" ? "N" : r.kind === "font" ? "F" : "I"}</span>
                    <span>{r.name}</span>
                    <span className="tail">{r.kind}, {r.detail}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {rows.length === 0 ? <p className="dim" style={{ padding: "4px 10px", margin: 0 }}>No assets.</p> : null}
      </div>
    </details>
  );
}
