import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "./Button";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** Props of {@link Dialog}. */
export interface DialogProps {
  title: string;
  children: ReactNode;
  /** Escape. */
  onCancel(): void;
}

/**
 * A modal dialog (`role="dialog"`, `aria-modal`): focus moves in on open, Tab stays inside, Escape cancels, and focus
 * returns to what had it before.
 *
 * @example
 * <Dialog title="New script component" onCancel={close}>...</Dialog>
 */
export function Dialog({ title, children, onCancel }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("[data-autofocus], input, select, textarea") ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    return () => before?.focus?.();
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === "Tab" && ref.current) {
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(17,24,39,.25)", zIndex: 50, display: "grid", placeItems: "center" }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKey} style={{ background: "var(--bk)", border: "1px solid var(--line)", borderRadius: 8, boxShadow: "var(--shadow)", padding: 16, minWidth: 300, display: "grid", gap: 10 }}>
        <div id={titleId} className="px" style={{ color: "var(--acc)" }}>
          {title}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Props of {@link PromptDialog}. */
export interface PromptDialogProps {
  title: string;
  label: string;
  initial?: string;
  confirm?: string;
  /** Returns an error message, or `null` when the value is acceptable. */
  validate?(value: string): string | null;
  onSubmit(value: string): void;
  onCancel(): void;
}

/**
 * Asks for one line of text. The error of `validate` shows under the field and blocks the confirm button.
 *
 * @example
 * <PromptDialog title="Rename" label="Name" initial="hp" validate={check} onSubmit={rename} onCancel={close} />
 */
export function PromptDialog({ title, label, initial = "", confirm = "OK", validate, onSubmit, onCancel }: PromptDialogProps) {
  const [value, setValue] = useState(initial);
  const errId = useId();
  const error = validate?.(value) ?? null;
  return (
    <Dialog title={title} onCancel={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (error === null) onSubmit(value);
        }}
        style={{ display: "grid", gap: 8 }}
      >
        <label style={{ display: "grid", gap: 4 }}>
          <span>{label}</span>
          <input className="inp" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={error !== null} aria-describedby={error !== null ? errId : undefined} data-autofocus />
        </label>
        <div id={errId} role="alert" style={{ minHeight: 18, color: "var(--acc-pink)" }}>
          {error !== null ? `Error: ${error}` : ""}
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="inv" disabled={error !== null}>
            {confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
