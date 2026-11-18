/**
 * The messages between the editor and the sandboxed play frame (`postMessage`). Everything that crosses is plain data,
 * and both sides parse what they receive: the frame has an opaque origin and the editor must not trust it, nor the frame
 * the page that embeds it. Parsing never throws; an unknown or malformed message is `null`.
 *
 * ```
 * editor -> frame: load, module, play, pause, stop, patch, setData, fire
 * frame -> editor: ready, loaded, state, data, diag, stats, escape
 * ```
 * Messages from the frame are batched once per animation frame.
 */
import type { TransitionSig } from "../animate/machine-live";
import { isSig } from "../animate/machine-live";
import type { LivePatch } from "../stage/patches";

/** A view model value. */
export type DataValue = number | string | boolean;

/** Compiled scripts by normalized path (`scripts/Spawner.ts`): CommonJS source the frame evaluates. */
export type ScriptModules = Readonly<Record<string, string>>;

/** A diagnostic as it travels: no spans, just where to look. */
export interface WireDiagnostic {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  /** The node or component it concerns, when known. */
  where?: string;
  /** Where in the project's source it is, when known (a script error, mapped back to the TypeScript the user wrote). */
  path?: string;
  line?: number;
  col?: number;
  /** The mapped call stack of a script error. */
  stack?: string;
}

/** Editor to frame. */
export type ToFrame =
  | { t: "load"; id: number; source: string; artboard: string; scripts: ScriptModules }
  /** A script was saved while the scene plays: its new compiled code. The frame swaps the classes in place (hot reload). */
  | { t: "module"; file: string; code: string }
  | { t: "play" }
  | { t: "pause" }
  | { t: "stop" }
  | { t: "patch"; patches: LivePatch[] }
  | { t: "setData"; path: string; value: DataValue }
  | { t: "fire"; path: string };

/** Frame to editor. */
export type FromFrame =
  | { t: "ready" }
  | { t: "loaded"; id: number; ok: boolean; diagnostics: WireDiagnostic[]; entities: number }
  | { t: "state"; machine: string; state: string; transition?: TransitionSig }
  | { t: "data"; changes: [string, DataValue][] }
  | { t: "diag"; d: WireDiagnostic }
  | { t: "stats"; ms: number; ents: number }
  | { t: "escape" };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === "string";
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isData = (x: unknown): x is DataValue => isStr(x) || isNum(x) || typeof x === "boolean";
const own = (o: Record<string, unknown>, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

function isValue(x: unknown, depth = 0): boolean {
  if (!isObj(x) || depth > 4) return false;
  switch (own(x, "t")) {
    case "num":
      return isNum(own(x, "v"));
    case "bool":
      return typeof own(x, "v") === "boolean";
    case "ident":
    case "str":
      return isStr(own(x, "v"));
    case "vec":
      return isNum(own(x, "x")) && isNum(own(x, "y"));
    case "list": {
      const items = own(x, "items");
      return Array.isArray(items) && items.every((i) => isValue(i, depth + 1));
    }
    default:
      return false;
  }
}

function isPatch(x: unknown): x is LivePatch {
  if (!isObj(x)) return false;
  switch (own(x, "k")) {
    case "pos":
      return isStr(own(x, "id")) && isNum(own(x, "x")) && isNum(own(x, "y"));
    case "size":
      return isStr(own(x, "id")) && isNum(own(x, "w")) && isNum(own(x, "h"));
    case "str":
      return isStr(own(x, "id")) && ["text", "fill", "color", "align", "sprite", "font", "blend"].includes(own(x, "prop") as string) && isStr(own(x, "value"));
    case "opacity":
    case "frame":
      return isStr(own(x, "id")) && isNum(own(x, "value"));
    case "tsize":
      return isStr(own(x, "id")) && isNum(own(x, "size"));
    case "field":
      return isStr(own(x, "id")) && isStr(own(x, "type")) && isStr(own(x, "key")) && isValue(own(x, "value"));
    case "vm":
      return isStr(own(x, "vm")) && isStr(own(x, "prop")) && isData(own(x, "value"));
    default:
      return false;
  }
}

function isDiag(x: unknown): x is WireDiagnostic {
  return isObj(x) && ["error", "warning", "info"].includes(own(x, "severity") as string) && isStr(own(x, "code")) && isStr(own(x, "message")) && (own(x, "where") === undefined || isStr(own(x, "where"))) && (own(x, "path") === undefined || isStr(own(x, "path"))) && (own(x, "line") === undefined || isNum(own(x, "line"))) && (own(x, "col") === undefined || isNum(own(x, "col"))) && (own(x, "stack") === undefined || isStr(own(x, "stack")));
}

/**
 * Reads a message the frame received. Returns `null` for anything that is not exactly a `ToFrame` message.
 *
 * @example
 * const m = parseToFrame(event.data);
 * if (m?.t === "play") player.play();
 */
export function parseToFrame(x: unknown): ToFrame | null {
  if (!isObj(x)) return null;
  switch (own(x, "t")) {
    case "load": {
      const scripts = own(x, "scripts");
      if (!isNum(own(x, "id")) || !isStr(own(x, "source")) || !isStr(own(x, "artboard")) || !isObj(scripts)) return null;
      const out: Record<string, string> = Object.create(null) as Record<string, string>;
      for (const k of Object.keys(scripts)) {
        const v = own(scripts, k);
        if (!isStr(v)) return null;
        out[k] = v;
      }
      return { t: "load", id: own(x, "id") as number, source: own(x, "source") as string, artboard: own(x, "artboard") as string, scripts: out };
    }
    case "module":
      return isStr(own(x, "file")) && isStr(own(x, "code")) ? { t: "module", file: own(x, "file") as string, code: own(x, "code") as string } : null;
    case "play":
    case "pause":
    case "stop":
      return { t: own(x, "t") as "play" };
    case "patch": {
      const p = own(x, "patches");
      return Array.isArray(p) && p.every(isPatch) ? { t: "patch", patches: p } : null;
    }
    case "setData":
      return isStr(own(x, "path")) && isData(own(x, "value")) ? { t: "setData", path: own(x, "path") as string, value: own(x, "value") as DataValue } : null;
    case "fire":
      return isStr(own(x, "path")) ? { t: "fire", path: own(x, "path") as string } : null;
    default:
      return null;
  }
}

/** Reads a message the editor received from the frame. Returns `null` for anything that is not exactly a `FromFrame` message. */
export function parseFromFrame(x: unknown): FromFrame | null {
  if (!isObj(x)) return null;
  switch (own(x, "t")) {
    case "ready":
      return { t: "ready" };
    case "escape":
      return { t: "escape" };
    case "loaded": {
      const d = own(x, "diagnostics");
      return isNum(own(x, "id")) && typeof own(x, "ok") === "boolean" && Array.isArray(d) && d.every(isDiag) && isNum(own(x, "entities"))
        ? { t: "loaded", id: own(x, "id") as number, ok: own(x, "ok") as boolean, diagnostics: d, entities: own(x, "entities") as number }
        : null;
    }
    case "state":
      if (!isStr(own(x, "machine")) || !isStr(own(x, "state"))) return null;
      return { t: "state", machine: own(x, "machine") as string, state: own(x, "state") as string, ...(isSig(own(x, "transition")) ? { transition: own(x, "transition") as TransitionSig } : {}) };
    case "data": {
      const c = own(x, "changes");
      if (!Array.isArray(c)) return null;
      const out: [string, DataValue][] = [];
      for (const e of c) {
        if (!Array.isArray(e) || e.length !== 2 || !isStr(e[0]) || !isData(e[1])) return null;
        out.push([e[0], e[1]]);
      }
      return { t: "data", changes: out };
    }
    case "diag":
      return isDiag(own(x, "d")) ? { t: "diag", d: own(x, "d") as WireDiagnostic } : null;
    case "stats":
      return isNum(own(x, "ms")) && isNum(own(x, "ents")) ? { t: "stats", ms: own(x, "ms") as number, ents: own(x, "ents") as number } : null;
    default:
      return null;
  }
}

/** One side of the connection: send plain data, receive parsed messages. */
export interface Transport<Out, In> {
  post(message: Out): void;
  /** Calls `cb` for every valid message. Returns the function that stops listening. */
  listen(cb: (message: In) => void): () => void;
  dispose(): void;
}
