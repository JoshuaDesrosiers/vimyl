import { useMemo, useRef, useState } from "react";
import { useEditor } from "../app/context";
import { Tabs, type TabItem } from "../theme/Tabs";
import { virtualWindow } from "../theme/tree-nav";
import { useComputedValue, useSignalValue } from "../theme/use-signal";
import { highlightGrd, highlightTs, splitLines, type Token } from "./highlight";

const LINE_HEIGHT = 21;

/** The lines of highlighted source, windowed: only the lines near the scroll position are in the DOM. */
function Source({ lines, label }: { lines: readonly Token[][]; label: string }) {
  const [scrollTop, setScrollTop] = useState(0);
  const virtual = lines.length > 400;
  const win = virtual ? virtualWindow(lines.length, LINE_HEIGHT, scrollTop, 900, 20) : { start: 0, end: lines.length };
  const shown = lines.slice(win.start, win.end);
  return (
    <div className="code-scroll" role="region" aria-label={label} tabIndex={0} onScroll={virtual ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}>
      <pre className="src" style={virtual ? { height: lines.length * LINE_HEIGHT, position: "relative" } : undefined}>
        {shown.map((tokens, k) => {
          const i = win.start + k;
          return (
            <div key={i} style={virtual ? { position: "absolute", top: i * LINE_HEIGHT, height: LINE_HEIGHT } : undefined}>
              <span className="ln" aria-hidden="true">{i + 1}</span>
              {tokens.map((t, j) => (t.cls === "" ? t.text : <span key={j} className={t.cls}>{t.text}</span>))}
            </div>
          );
        })}
      </pre>
    </div>
  );
}

/**
 * Code mode: the live `.grd` file and every script, as highlighted source. The `.grd` tab follows the document as it is edited
 * (it shows the canonical text the file would be saved with); scripts show their text. Editing in place comes with
 * `editor-scripts`; here the source is read-only.
 */
export function CodeView() {
  const editor = useEditor();
  const mode = useSignalValue(editor.layout.mode);
  const active = mode === "code";
  const project = useSignalValue(editor.project);
  const tab = useSignalValue(editor.codeTab);
  const doc = useSignalValue(project.activeDoc);
  const scripts = useSignalValue(project.scripts);
  // While the view is hidden nothing is tokenized: a drag on the stage would otherwise re-highlight the file on every move.
  const live = useComputedValue(() => {
    const d = project.activeDoc.value;
    if (d === null) return "";
    if (!active) return null;
    void d.file.value;
    void d.dirty.value;
    return d.text();
  }, [project, active]);
  const last = useRef("");
  if (live !== null) last.current = live;
  const text = live ?? last.current;
  const grdLines = useMemo(() => splitLines(highlightGrd(text)), [text]);
  const script = tab !== null ? scripts.get(tab) : undefined;
  const scriptLines = useMemo(() => (script === undefined ? [] : splitLines(highlightTs(script.text))), [script]);

  const tabs: TabItem[] = [
    { id: "grd", label: doc?.name ?? "no file", panelId: "code-panel" },
    ...[...scripts.keys()].map((p) => ({ id: p, label: p.replace(/^scripts\//, ""), panelId: "code-panel" })),
  ];
  const selected = script !== undefined && tab !== null ? tab : "grd";
  return (
    <div className="code-view">
      <div className="code-tabs">
        <Tabs label="Source files" tabs={tabs} selected={selected} onSelect={(id) => (editor.codeTab.value = id === "grd" ? null : id)} />
        <span className="dim" style={{ marginLeft: "auto", padding: "0 12px", alignSelf: "center" }}>{selected === "grd" ? "live" : "script"} · read-only</span>
      </div>
      <div id="code-panel" role="tabpanel" aria-labelledby={`tab-${selected}`} style={{ minHeight: 0, display: "grid" }}>
        {selected === "grd" ? <Source lines={grdLines} label={`${doc?.name ?? "file"} source`} /> : <Source lines={scriptLines} label={`${selected} source`} />}
      </div>
    </div>
  );
}
