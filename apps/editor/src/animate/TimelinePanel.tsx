import { useEffect, useState } from "react";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import { ONION_MAX } from "./state";
import type { TimelineController } from "./timeline-controller";
import { TimelineBody } from "./TimelineBody";

/** A whole-number field that applies a value when it is a valid one and goes back to the real value when left empty or wrong. */
function IntField({ label, value, min, max, onCommit, width = 56 }: { label: string; value: number; min: number; max: number; onCommit(n: number): void; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const apply = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() !== "" && Number.isInteger(n) && n >= min && n <= max) onCommit(n);
  };
  return (
    <label className="tl-field">
      <span className="dim">{label}</span>
      <input
        className="inp"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        style={{ width }}
        value={text}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value);
          apply(e.target.value);
        }}
        onBlur={() => setText(String(value))}
      />
    </label>
  );
}

/**
 * The Timeline tab: which timeline is open and its length, frame rate and loop; auto-key (Record) and onion skin controls; then
 * the track list, ruler and key grid.
 */
export function TimelinePanel({ ctl }: { ctl: TimelineController }) {
  const editor = useEditor();
  const a = editor.animate;
  const list = useSignalValue(ctl.timelines);
  const tl = useSignalValue(ctl.active);
  const frame = useSignalValue(a.frame);
  const record = useSignalValue(a.record);
  const onion = useSignalValue(a.onion);
  const preview = useSignalValue(a.preview);

  return (
    <div className="tl">
      <div className="tl-bar" role="toolbar" aria-label="Timeline settings">
        <label className="tl-field">
          <span className="dim">Timeline</span>
          <select className="inp" aria-label="Timeline" value={tl?.name ?? ""} disabled={list.length === 0} onChange={(e) => ctl.open(e.target.value)} style={{ width: 150 }}>
            {list.length === 0 ? <option value="">none</option> : null}
            {list.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn sm" onClick={() => ctl.newTimeline()}>
          New
        </button>
        {tl !== null ? (
          <>
            <IntField label="Frames" value={tl.frames} min={1} max={9999} onCommit={(n) => ctl.setProps({ frames: n })} />
            <IntField label="FPS" value={tl.fps} min={1} max={120} onCommit={(n) => ctl.setProps({ fps: n })} width={48} />
            <label className="tl-field">
              <input type="checkbox" className="chk" checked={tl.loop} onChange={(e) => ctl.setProps({ loop: e.target.checked })} aria-label="Loop" />
              <span>Loop</span>
            </label>
            <span className="tl-sep" aria-hidden="true" />
            <span className="tl-frame" data-testid="frame-readout" aria-label={`Frame ${frame} of ${tl.frames}`}>
              <span className="dim">Frame</span> {frame}
              <span className="dim"> / {tl.frames}</span>
            </span>
            <span className="tl-sep" aria-hidden="true" />
            <button type="button" className="btn sm tl-rec" aria-pressed={record} title="Auto-key: a change to a property writes a key at the playhead" onClick={() => (a.record.value = !record)}>
              Record
            </button>
            <span className="tl-onion" role="group" aria-label="Onion skin">
              <button type="button" className="btn sm" aria-pressed={onion.on} title="Show the selected node at the frames before and after the playhead" onClick={() => ctl.setOnion({ on: !onion.on })}>
                Onion
              </button>
              <IntField label="Before" value={onion.before} min={0} max={ONION_MAX} onCommit={(n) => ctl.setOnion({ before: n })} width={44} />
              <IntField label="After" value={onion.after} min={0} max={ONION_MAX} onCommit={(n) => ctl.setOnion({ after: n })} width={44} />
            </span>
            {preview === "timeline" ? <span className="dim tl-hint">playing {tl.name}</span> : null}
          </>
        ) : null}
      </div>
      <TimelineBody ctl={ctl} />
    </div>
  );
}
