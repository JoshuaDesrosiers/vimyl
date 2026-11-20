import type { Data } from "../types";

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Truthiness of a data value: `true`, non-zero numbers, and strings other than "", "false" and "0". */
export const truthy = (v: unknown): boolean =>
  v === true || (typeof v === "number" && v !== 0) || (typeof v === "string" && v !== "" && v !== "false" && v !== "0");

/** Parses a typed value: `true`/`false` become booleans, numeric text a number, anything else a string without quotes. */
export function parseVal(r: unknown): string | number | boolean {
  const s = String(r).trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (s !== "" && isFinite(+s)) return +s;
  return s.replace(/^"|"$/g, "");
}

const COND = /^(!?)([A-Za-z_]\w*)(?:(==|!=|>=|<=|>|<)(.+))?$/;

/** Evaluates `KEY`, `!KEY`, or `KEY op value` (`== != >= <= > <`) against the data map. Bad syntax is false. */
export function evalCond(cond: string, data: Data): boolean {
  const m = cond.match(COND);
  if (!m) return false;
  const key = m[2] as string;
  const v = own(data, key) ? data[key] : undefined;
  let res: boolean;
  if (!m[3]) res = truthy(v);
  else {
    const rv = parseVal(m[4] as string);
    const lv = typeof rv === "number" ? Number(v) : typeof rv === "boolean" ? truthy(v) : v;
    const a = lv as number;
    const b = rv as number;
    switch (m[3]) {
      case "==":
        res = lv === rv;
        break;
      case "!=":
        res = lv !== rv;
        break;
      case ">=":
        res = a >= b;
        break;
      case "<=":
        res = a <= b;
        break;
      case ">":
        res = a > b;
        break;
      default:
        res = a < b;
    }
  }
  return m[1] ? !res : res;
}

/** Replaces `{KEY}` with the data value. An unknown key stays as `{KEY}`. */
export function interp(text: string, data: Data): string {
  return text.replace(/\{([A-Za-z_]\w*)\}/g, (_, k: string) => (own(data, k) ? String(data[k]) : `{${k}}`));
}
