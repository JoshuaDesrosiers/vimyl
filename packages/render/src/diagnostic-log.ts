/**
 * A small capped, de-duplicated diagnostic log shared by the backends.
 */
import { ZERO_SPAN, diag, type Diagnostic, type Severity } from "@griddle/lang";

const MAX = 64;

/** Collects diagnostics. A message that was already reported is not added twice. */
export class DiagnosticLog {
  readonly items: Diagnostic[] = [];
  #seen = new Set<string>();

  /** Adds a diagnostic unless the same code and message are already in the log or the log is full. */
  add(severity: Severity, code: string, message: string, hint?: string): void {
    const key = code + "\n" + message;
    if (this.items.length >= MAX || this.#seen.has(key)) return;
    this.#seen.add(key);
    this.items.push(diag(severity, code, message, ZERO_SPAN, hint));
  }
}
