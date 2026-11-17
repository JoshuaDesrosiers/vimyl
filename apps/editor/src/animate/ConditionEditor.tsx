import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { printExpr, type TransitionNode, type TransitionTrigger } from "@griddle/lang";
import { useEditor } from "../app/context";
import { useSignalValue } from "../theme/use-signal";
import { completionsAt, parseCondition, triggerPaths, type ConditionProblem } from "./condition";
import type { MachineController } from "./machine-controller";

type Kind = TransitionTrigger["kind"];

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "when", label: "When a condition is true" },
  { kind: "on", label: "On a trigger" },
  { kind: "afterEnd", label: "After its timelines end" },
  { kind: "afterMs", label: "After a delay" },
];

/** The starting text of the fields for a transition. */
function initial(t: TransitionNode): { kind: Kind; text: string; on: string; ms: string } {
  const tr = t.trigger;
  return {
    kind: tr.kind,
    text: tr.kind === "when" ? printExpr(tr.expr) : "",
    on: tr.kind === "on" ? tr.path.segments.join(".") : "",
    ms: tr.kind === "afterMs" ? String(tr.ms) : "500",
  };
}

/** A trigger from the fields, or the problems that stop it being one. */
function build(kind: Kind, text: string, on: string, ms: string): { trigger: TransitionTrigger | null; problems: ConditionProblem[] } {
  switch (kind) {
    case "when": {
      const r = parseCondition(text);
      return { trigger: r.expr === null ? null : { kind: "when", expr: r.expr }, problems: r.problems };
    }
    case "on": {
      const segments = on.split(".").filter(Boolean);
      if (segments.length !== 2) return { trigger: null, problems: [{ severity: "error", message: "choose a trigger property of a view model", col: null }] };
      return { trigger: { kind: "on", path: { kind: "path", segments, span: { line: 1, col: 1, len: 0 } } }, problems: [] };
    }
    case "afterEnd":
      return { trigger: { kind: "afterEnd" }, problems: [] };
    case "afterMs": {
      const n = Number(ms);
      if (ms.trim() === "" || !Number.isInteger(n) || n < 0) return { trigger: null, problems: [{ severity: "error", message: "the delay is a whole number of milliseconds", col: null }] };
      return { trigger: { kind: "afterMs", ms: n }, problems: [] };
    }
  }
}

/**
 * Edits what makes a transition fire: a `when` condition with live validation (the parser's messages, then the validator's on the
 * whole file) and autocomplete over view model paths; an `on` trigger picker; `after end`; or `after N ms`.
 * Enter applies when the text is valid, Escape closes, ArrowDown and Up walk the suggestions and Tab takes one.
 */
export function ConditionEditor({ ctl, index, onClose, autoFocus = true }: { ctl: MachineController; index: number; onClose(): void; autoFocus?: boolean }) {
  const editor = useEditor();
  const machine = useSignalValue(ctl.active);
  const project = useSignalValue(editor.project);
  const doc = useSignalValue(editor.doc);
  const file = doc === null ? null : doc.file.value;
  const t = machine?.transitions[index];
  const seed = useMemo(() => (t === undefined ? null : initial(t)), [t]);
  const [kind, setKind] = useState<Kind>(seed?.kind ?? "when");
  const [text, setText] = useState(seed?.text ?? "");
  const [on, setOn] = useState(seed?.on ?? "");
  const [ms, setMs] = useState(seed?.ms ?? "500");
  const [caret, setCaret] = useState(seed?.text.length ?? 0);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-list`;

  // A different transition (the order changed, or another edge was chosen) starts from its own values.
  useEffect(() => {
    if (seed === null) return;
    setKind(seed.kind);
    setText(seed.text);
    setCaret(seed.text.length);
    setOn(seed.on);
    setMs(seed.ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus, index]);

  const built = useMemo(() => build(kind, text, on, ms), [kind, text, on, ms]);
  const semantic = useMemo(() => (built.trigger === null || file === null ? [] : ctl.check(index, built.trigger)), [built.trigger, file, ctl, index, project]);
  const problems = [...built.problems, ...semantic];
  const hasError = built.trigger === null || problems.some((p) => p.severity === "error");
  const completions = useMemo(() => (kind === "when" && file !== null && open ? completionsAt(text, caret, file) : null), [kind, text, caret, file, open]);
  const triggers = useMemo(() => (file === null ? [] : triggerPaths(file)), [file]);

  if (t === undefined || machine === null) return null;

  const apply = () => {
    if (hasError || built.trigger === null) return;
    ctl.setTrigger(index, built.trigger);
    onClose();
  };
  const pick = (i: number) => {
    const c = completions?.items[i];
    if (c === undefined || completions === null) return;
    const next = text.slice(0, completions.from) + c.insert + text.slice(completions.to);
    setText(next);
    const at = completions.from + c.insert.length;
    setCaret(at);
    setActive(-1);
    setTimeout(() => {
      input.current?.focus();
      input.current?.setSelectionRange(at, at);
    }, 0);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = completions?.items.length ?? 0;
    if (e.key === "ArrowDown" && !open) {
      e.preventDefault();
      setCaret(e.currentTarget.selectionStart ?? text.length);
      setOpen(true);
    } else if (e.key === "ArrowDown" && n > 0) {
      e.preventDefault();
      setActive((a) => (a + 1) % n);
    } else if (e.key === "ArrowUp" && n > 0) {
      e.preventDefault();
      setActive((a) => (a <= 0 ? n - 1 : a - 1));
    } else if (e.key === "Tab" && !e.shiftKey && active >= 0 && n > 0) {
      e.preventDefault();
      pick(active);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && n > 0) pick(active);
      else apply();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (open && n > 0) setOpen(false);
      else onClose();
    }
  };

  return (
    <div className="cond" role="group" aria-label={`Edit transition ${t.from === "*" ? "from any state" : `from ${t.from}`} to ${t.to}`}>
      <label className="cond-row">
        <span className="dim">Fires</span>
        <select className="inp" value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="What makes it fire">
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      {kind === "when" ? (
        <div className="cond-row cond-input">
          <span className="dim">When</span>
          <input
            ref={input}
            className="inp"
            role="combobox"
            aria-label="Condition"
            aria-autocomplete="list"
            aria-expanded={open && (completions?.items.length ?? 0) > 0}
            aria-controls={listId}
            aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
            aria-invalid={hasError}
            aria-describedby={`${id}-problems`}
            spellCheck={false}
            autoComplete="off"
            value={text}
            placeholder="Player.hp < 25"
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              setOpen(true);
              setActive(-1);
            }}
            onKeyUp={(e) => {
              if (e.key.startsWith("Arrow") && e.key !== "ArrowDown" && e.key !== "ArrowUp") setCaret(e.currentTarget.selectionStart ?? 0);
            }}
            onClick={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
            onKeyDown={onKey}
          />
          <ul id={listId} role="listbox" aria-label="Suggestions" className="cond-list" hidden={!(open && (completions?.items.length ?? 0) > 0)}>
            {(completions?.items ?? []).map((c, i) => (
              <li key={c.label} id={`${id}-opt-${i}`} role="option" aria-selected={i === active} className={i === active ? "sel" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
                <span>{c.label}</span>
                <span className="dim"> {c.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {kind === "on" ? (
        <label className="cond-row">
          <span className="dim">Trigger</span>
          <select className="inp" value={on} aria-label="Trigger" onChange={(e) => setOn(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onClose()}>
            <option value="">choose...</option>
            {triggers.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            {on !== "" && !triggers.includes(on) ? <option value={on}>{on} (missing)</option> : null}
          </select>
        </label>
      ) : null}
      {kind === "afterMs" ? (
        <label className="cond-row">
          <span className="dim">Delay (ms)</span>
          <input className="inp" type="number" min={0} step={50} value={ms} aria-label="Delay in milliseconds" onChange={(e) => setMs(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? apply() : e.key === "Escape" ? onClose() : undefined)} />
        </label>
      ) : null}
      {kind === "afterEnd" ? <p className="dim cond-note">Fires when every timeline of the state has played to its end.</p> : null}
      <div id={`${id}-problems`} className="cond-problems" role="status" aria-live="polite">
        {problems.length === 0 ? <span className="dim">ok</span> : null}
        {problems.map((p, i) => (
          <p key={i} className={p.severity === "error" ? "err" : "warn"}>
            <span className="px">{p.severity}</span> {p.col !== null ? `column ${p.col}: ` : ""}
            {p.message}
            {p.hint !== undefined ? <span className="dim"> ({p.hint})</span> : null}
          </p>
        ))}
      </div>
      <div className="cond-actions">
        <button type="button" className="btn sm inv" disabled={hasError} onClick={apply}>
          Apply
        </button>
        <button type="button" className="btn sm" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
