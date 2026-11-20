import type { Data } from "../types";
import { screenBy as langScreenBy } from "../lang/compile";
import { parseVal, truthy } from "./cond";
import type { RunState } from "./run";

/** One click or swipe action, parsed from a class such as `toggle-MENU` or `Home`. */
export type Action =
  | { kind: "toggle" | "inc" | "dec" | "show" | "hide"; key: string }
  | { kind: "set"; key: string; value: string | number | boolean }
  | { kind: "back" }
  | { kind: "play" }
  | { kind: "go"; ref: string };

/** The result of applying an action: the new run state, a log line, and whether it worked. */
export interface ActResult {
  run: RunState;
  log: string;
  ok: boolean;
}

/** Finds a screen by exact name (quotes stripped), then case-insensitive name, then slug. */
export function screenBy<T extends { id: string; name: string }>(doc: { screens: readonly T[] }, ref: string): T | null {
  const q = ref.replace(/^"|"$/g, "");
  const exact = doc.screens.find((s) => s.name === q);
  if (exact) return exact;
  const hit = langScreenBy(ref, doc.screens);
  return doc.screens.find((s) => s === hit) ?? null;
}

const KEY = "[A-Za-z_]\\w*";
const DATA_RX = new RegExp(`^(toggle|inc|dec|show|hide)-(${KEY})$`);
const SET_RX = new RegExp(`^set-(${KEY})=(.*)$`);

/** Parses an action string. Anything that isn't a data action, `back` or `play` is a screen reference. Empty text gives null. */
export function parseAction(str: string): Action | null {
  const a = str.trim();
  if (!a) return null;
  if (a === "back") return { kind: "back" };
  if (a === "play") return { kind: "play" };
  let m = a.match(DATA_RX);
  if (m) return { kind: m[1] as "toggle" | "inc" | "dec" | "show" | "hide", key: m[2] as string };
  m = a.match(SET_RX);
  if (m) return { kind: "set", key: m[1] as string, value: parseVal(m[2] as string) };
  return { kind: "go", ref: a };
}

const show = (v: unknown): string => JSON.stringify(v);

/**
 * Applies an action to a run state without mutating its inputs.
 * `tr` is the transition of the element that fired the action (screen references use `push` when it is empty).
 */
export function applyAction(
  action: Action,
  run: RunState,
  doc: { screens: readonly { id: string; name: string }[] },
  tr?: string | null,
): ActResult {
  const nameOf = (id: string): string => doc.screens.find((s) => s.id === id)?.name ?? id;
  const setData = (key: string, value: string | number | boolean): ActResult => {
    const data: Data = { ...run.data, [key]: value };
    return { run: { ...run, data }, log: `${action.kind} ${key}=${show(value)}`, ok: true };
  };
  switch (action.kind) {
    case "toggle":
      return setData(action.key, !truthy(run.data[action.key]));
    case "inc":
    case "dec":
      return setData(action.key, (+(run.data[action.key] ?? 0) || 0) + (action.kind === "inc" ? 1 : -1));
    case "show":
    case "hide":
      return setData(action.key, action.kind === "show");
    case "set":
      return setData(action.key, action.value);
    case "back": {
      const prev = run.history[run.history.length - 1];
      if (prev === undefined) return { run, log: "Nothing to go back to", ok: false };
      return {
        run: { ...run, screenId: prev, history: run.history.slice(0, -1), tr: "back", replay: run.replay + 1 },
        log: `← ${nameOf(prev)}`,
        ok: true,
      };
    }
    case "play":
      return { run: { ...run, tr: "none", replay: run.replay + 1 }, log: `play ${nameOf(run.screenId)}`, ok: true };
    case "go": {
      const sc = screenBy(doc, action.ref);
      if (!sc) return { run, log: `No screen called ${action.ref.replace(/"/g, "")}`, ok: false };
      return {
        run: { ...run, screenId: sc.id, history: [...run.history, run.screenId], tr: tr || "push", replay: run.replay + 1 },
        log: `→ ${sc.name}`,
        ok: true,
      };
    }
  }
}
