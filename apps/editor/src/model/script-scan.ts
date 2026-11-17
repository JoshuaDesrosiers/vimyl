/**
 * A static scan of a component script for its `@field` declarations. The inspector needs a component's schema
 * before (and without) running the script: scripts only ever run inside the sandboxed play frame, never in the editor's
 * own realm. The scan reads the TypeScript text with a single-pass tokenizer (no regex over source, no evaluation)
 * and builds the same `ComponentSchema` shape `@griddle/core`'s `extractSchema` builds from the live class:
 * type from `@field({ type })` or the initializer, `min`, `max`, `step`, `options`, `of`, `tooltip`, and the default
 * from the initializer (`data` and `prefab` fields default to the capitalized field name, like `extractSchema`).
 *
 * `editor-scripts` replaces this with extraction in an isolated worker realm; the contract (`ComponentSchema[]`) is the same.
 */
import type { ComponentSchema, FieldSchema, FieldType, Value } from "@griddle/lang";

type Tok = { k: "id" | "num" | "str" | "punct" | "tpl"; v: string; line: number };

const PUNCT3 = new Set(["...", "===", "!=="]);
const PUNCT2 = new Set(["=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "**"]);

/** Tokenizes TypeScript well enough to find classes and members: skips comments, keeps strings and numbers as tokens. */
export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 10) {
      line++;
      i++;
    } else if (c === 32 || c === 9 || c === 13) i++;
    else if (c === 47 && src.charCodeAt(i + 1) === 47) {
      while (i < n && src.charCodeAt(i) !== 10) i++;
    } else if (c === 47 && src.charCodeAt(i + 1) === 42) {
      i += 2;
      while (i < n && !(src.charCodeAt(i) === 42 && src.charCodeAt(i + 1) === 47)) {
        if (src.charCodeAt(i) === 10) line++;
        i++;
      }
      i += 2;
    } else if (c === 34 || c === 39) {
      let j = i + 1;
      let s = "";
      while (j < n && src.charCodeAt(j) !== c && src.charCodeAt(j) !== 10) {
        if (src.charCodeAt(j) === 92 && j + 1 < n) {
          const e = src[j + 1]!;
          s += e === "n" ? "\n" : e === "t" ? "\t" : e;
          j += 2;
        } else s += src[j++]!;
      }
      out.push({ k: "str", v: s, line });
      i = j + 1;
    } else if (c === 96) {
      // Template literal: skipped as one token, nested `${ }` included.
      let j = i + 1;
      let depth = 0;
      while (j < n) {
        const d = src.charCodeAt(j);
        if (d === 92) j++;
        else if (d === 10) line++;
        else if (d === 36 && src.charCodeAt(j + 1) === 123) {
          depth++;
          j++;
        } else if (d === 125 && depth > 0) depth--;
        else if (d === 96 && depth === 0) break;
        j++;
      }
      out.push({ k: "tpl", v: "", line });
      i = j + 1;
    } else if ((c >= 48 && c <= 57) || (c === 46 && src.charCodeAt(i + 1) >= 48 && src.charCodeAt(i + 1) <= 57)) {
      let j = i;
      while (j < n && /[0-9a-fA-FxXoObB._eE]/.test(src[j]!)) {
        if ((src[j] === "e" || src[j] === "E") && (src[j + 1] === "+" || src[j + 1] === "-")) j++;
        j++;
      }
      out.push({ k: "num", v: src.slice(i, j).replace(/_/g, ""), line });
      i = j;
    } else if (/[A-Za-z_$]/.test(src[i]!)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j]!)) j++;
      out.push({ k: "id", v: src.slice(i, j), line });
      i = j;
    } else {
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      const p = PUNCT3.has(three) ? three : PUNCT2.has(two) ? two : src[i]!;
      out.push({ k: "punct", v: p, line });
      i += p.length;
    }
  }
  return out;
}

const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

/** Index just past the bracket that closes the one at `at`. */
function closeOf(t: readonly Tok[], at: number): number {
  let depth = 0;
  for (let i = at; i < t.length; i++) {
    const p = t[i]!;
    if (p.k !== "punct") continue;
    if (OPEN.has(p.v)) depth++;
    else if (CLOSE.has(p.v) && --depth === 0) return i + 1;
  }
  return t.length;
}

/** A literal read from tokens: number, string, boolean, array, or object of literals. */
export type Lit = number | string | boolean | Lit[] | { [k: string]: Lit };

/** Reads a literal at `at`. Returns the literal and the next index, or `null` when the tokens are not a plain literal. */
export function readLiteral(t: readonly Tok[], at: number): { v: Lit; next: number } | null {
  const p = t[at];
  if (p === undefined) return null;
  if (p.k === "num") {
    const v = Number(p.v);
    return Number.isFinite(v) ? { v, next: at + 1 } : null;
  }
  if (p.k === "punct" && p.v === "-" && t[at + 1]?.k === "num") return { v: -Number(t[at + 1]!.v), next: at + 2 };
  if (p.k === "str") return { v: p.v, next: at + 1 };
  if (p.k === "id" && (p.v === "true" || p.v === "false")) return { v: p.v === "true", next: at + 1 };
  if (p.k === "punct" && p.v === "[") {
    const items: Lit[] = [];
    let i = at + 1;
    while (t[i] !== undefined && !(t[i]!.k === "punct" && t[i]!.v === "]")) {
      const r = readLiteral(t, i);
      if (r === null) return null;
      items.push(r.v);
      i = r.next;
      if (t[i]?.k === "punct" && t[i]!.v === ",") i++;
    }
    return { v: items, next: i + 1 };
  }
  if (p.k === "punct" && p.v === "{") {
    const obj: { [k: string]: Lit } = {};
    let i = at + 1;
    while (t[i] !== undefined && !(t[i]!.k === "punct" && t[i]!.v === "}")) {
      const key = t[i]!;
      if ((key.k !== "id" && key.k !== "str") || !(t[i + 1]?.k === "punct" && t[i + 1]!.v === ":")) return null;
      const r = readLiteral(t, i + 2);
      if (r === null) return null;
      obj[key.v] = r.v;
      i = r.next;
      if (t[i]?.k === "punct" && t[i]!.v === ",") i++;
    }
    return { v: obj, next: i + 1 };
  }
  return null;
}

/** What `@field(...)` said. */
interface FieldOpts {
  type?: FieldType;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  of?: FieldType;
  tooltip?: string;
  default?: string;
}

const FIELD_TYPES: readonly string[] = ["number", "int", "bool", "text", "enum", "color", "node", "prefab", "data", "asset", "vec2", "list"];

function readOpts(t: readonly Tok[], from: number, to: number): FieldOpts {
  // `from` is just after "(" and `to` is the index of ")".
  if (from >= to) return {};
  const r = readLiteral(t.slice(0, to), from);
  if (r === null || typeof r.v !== "object" || Array.isArray(r.v)) return {};
  const o = r.v;
  const out: FieldOpts = {};
  if (typeof o.type === "string" && FIELD_TYPES.includes(o.type)) out.type = o.type as FieldType;
  if (typeof o.min === "number") out.min = o.min;
  if (typeof o.max === "number") out.max = o.max;
  if (typeof o.step === "number") out.step = o.step;
  if (Array.isArray(o.options) && o.options.every((x) => typeof x === "string")) out.options = o.options as string[];
  if (typeof o.of === "string" && FIELD_TYPES.includes(o.of)) out.of = o.of as FieldType;
  if (typeof o.tooltip === "string") out.tooltip = o.tooltip;
  if (typeof o.default === "string") out.default = o.default;
  return out;
}

function inferType(v: Lit | undefined): FieldType | null {
  if (typeof v === "number") return "number";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "string") return "text";
  if (Array.isArray(v)) return "list";
  if (v !== undefined && typeof v.x === "number" && typeof v.y === "number") return "vec2";
  return null;
}

const capitalize = (s: string): string => (s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1));

function toValue(v: Lit, type: FieldType): Value | null {
  switch (type) {
    case "number":
    case "int":
      return typeof v === "number" ? { t: "num", v } : null;
    case "bool":
      return typeof v === "boolean" ? { t: "bool", v } : null;
    case "text":
    case "asset":
      return typeof v === "string" ? { t: "str", v } : null;
    case "enum":
    case "color":
    case "node":
    case "prefab":
    case "data":
      return typeof v === "string" ? { t: "ident", v } : null;
    case "vec2":
      return typeof v === "object" && !Array.isArray(v) && typeof v.x === "number" && typeof v.y === "number" ? { t: "vec", x: v.x, y: v.y } : null;
    case "list":
      return null;
  }
}

function buildField(key: string, o: FieldOpts, init: Lit | undefined): FieldSchema | string {
  const type = o.type ?? inferType(init);
  if (type === null) return `field \`${key}\` has no initializer to infer a type from`;
  let def: Value | null;
  let of: FieldType | undefined;
  if (type === "list") {
    const items = Array.isArray(init) ? init : [];
    of = o.of ?? inferType(items[0]) ?? undefined;
    if (of === undefined) return `list field \`${key}\` needs an item type`;
    const vs = items.map((i) => toValue(i, of!));
    if (vs.some((x) => x === null)) return `list field \`${key}\` has an item that is not a ${of}`;
    def = { t: "list", items: vs as Value[] };
  } else if (type === "node" || type === "prefab" || type === "data" || type === "asset") {
    const name = typeof init === "string" ? init : (o.default ?? (type === "data" || type === "prefab" ? capitalize(key) : ""));
    def = type === "asset" ? { t: "str", v: name } : { t: "ident", v: name };
  } else if (init === undefined) return `field \`${key}\` has no initializer`;
  else def = toValue(init, type);
  if (def === null) return `field \`${key}\` is ${type} but its initial value is not`;
  const f: FieldSchema = { key, type, default: def };
  if (o.min !== undefined) f.min = o.min;
  if (o.max !== undefined) f.max = o.max;
  if (o.step !== undefined) f.step = o.step;
  if (o.options !== undefined) f.options = o.options;
  if (of !== undefined) f.of = of;
  if (o.tooltip !== undefined) f.tooltip = o.tooltip;
  return f;
}

/** The result of scanning one script. */
export interface ScriptScan {
  schemas: ComponentSchema[];
  /** Problems with a field or class, with the 1-based line. */
  problems: { line: number; message: string }[];
}

/**
 * Finds every class that extends `Component` and its `@field` members.
 *
 * @example
 * const { schemas } = scanScript('class Mover extends Component { @field({ min: 0 }) speed = 48; }', "./scripts/Mover.ts");
 * schemas[0].fields[0]; // { key: "speed", type: "number", default: { t: "num", v: 48 }, min: 0 }
 */
export function scanScript(source: string, path: string): ScriptScan {
  const t = tokenize(source);
  const schemas: ComponentSchema[] = [];
  const problems: ScriptScan["problems"] = [];
  const isP = (i: number, v: string): boolean => t[i]?.k === "punct" && t[i]!.v === v;
  for (let i = 0; i < t.length; i++) {
    if (!(t[i]!.k === "id" && t[i]!.v === "class" && t[i + 1]?.k === "id" && t[i + 2]?.k === "id" && t[i + 2]!.v === "extends")) continue;
    const name = t[i + 1]!.v;
    let b = i + 3;
    while (b < t.length && !isP(b, "{")) b++;
    const end = closeOf(t, b);
    const fields: FieldSchema[] = [];
    let depth = 0;
    for (let j = b; j < end; j++) {
      const p = t[j]!;
      if (p.k === "punct" && OPEN.has(p.v)) {
        depth++;
        continue;
      }
      if (p.k === "punct" && CLOSE.has(p.v)) {
        depth--;
        continue;
      }
      if (depth !== 1 || !(isP(j, "@") && t[j + 1]?.k === "id" && t[j + 1]!.v === "field")) continue;
      let k = j + 2;
      let opts: FieldOpts = {};
      if (isP(k, "(")) {
        const close = closeOf(t, k);
        opts = readOpts(t, k + 1, close - 1);
        k = close;
      }
      while (t[k]?.k === "id" && ["public", "private", "protected", "readonly", "declare", "static", "accessor"].includes(t[k]!.v)) k++;
      const nameTok = t[k];
      if (nameTok === undefined || nameTok.k !== "id") continue;
      const key = nameTok.v;
      k++;
      if (isP(k, "!") || isP(k, "?")) k++;
      if (isP(k, ":")) {
        // Skip the type annotation up to `=` or `;` at bracket depth 0, or the end of the line unless the type continues.
        let angle = 0;
        k++;
        let prev = t[k - 1]!;
        while (k < end) {
          const q = t[k]!;
          if (q.k === "punct" && OPEN.has(q.v)) {
            k = closeOf(t, k);
            prev = t[k - 1]!;
            continue;
          }
          if (angle <= 0 && q.k === "punct" && (q.v === "=" || q.v === ";" || q.v === "}")) break;
          if (angle <= 0 && q.line > prev.line && !(prev.k === "punct" && ["|", "&", ",", "<", ":"].includes(prev.v))) break;
          if (q.k === "punct" && q.v === "<") angle++;
          else if (q.k === "punct" && q.v === ">") angle--;
          prev = q;
          k++;
        }
      }      let init: Lit | undefined;
      if (isP(k, "=")) {
        const r = readLiteral(t, k + 1);
        if (r !== null) init = r.v;
        else if (t[k + 1] !== undefined && !(t[k + 1]!.k === "id" && t[k + 1]!.v === "null")) problems.push({ line: nameTok.line, message: `field \`${key}\` starts at something that is not a plain value` });
      }
      const f = buildField(key, opts, init);
      if (typeof f === "string") problems.push({ line: nameTok.line, message: f });
      else fields.push(f);
    }
    schemas.push({ type: name, category: "Scripts", fields, source: { script: path } });
    i = end - 1;
  }
  return { schemas, problems };
}
