import type { Data, Dev, Node, PathDef } from "../types";
import { has } from "../lang/num";
import { DEVS, THEMES } from "../lang/tables";
import type { RolePalette, Theme } from "../lang/tables";
import type { Doc, DocStyle, Screen } from "./model";
import { defaultStyle, sampleData } from "./model";
import type { Placeable } from "./screens";
import { devFor, normScreens, placeScreens } from "./screens";

/** The saved format. `v` is 1; older saves have no `v`. */
export interface SavedDoc {
  v: 1;
  screens: Screen[];
  data: Data;
  theme: string;
  uid: number;
  style: DocStyle;
  brand: Doc["brand"];
  assets: Doc["assets"];
  user: Doc["user"];
  paths: Record<string, PathDef>;
}

/** Turns a document into its saved JSON text. */
export function serialize(doc: Doc): string {
  const saved: SavedDoc = {
    v: 1,
    screens: doc.screens,
    data: doc.data,
    theme: doc.theme,
    uid: doc.uid,
    style: doc.style,
    brand: doc.brand,
    assets: doc.assets,
    user: doc.user,
    paths: doc.paths,
  };
  return JSON.stringify(saved);
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const strMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (isObj(v)) for (const [k, x] of Object.entries(v)) if (typeof x === "string") out[k] = x;
  return out;
};

/** Reads the corner style; missing or bad fields take the defaults. */
function readStyle(v: unknown): DocStyle {
  const d = defaultStyle();
  if (!isObj(v)) return d;
  return {
    round: isNum(v["round"]) ? v["round"] : d.round,
    btn: v["btn"] === "square" || v["btn"] === "rounded" || v["btn"] === "pill" ? v["btn"] : d.btn,
    card: isNum(v["card"]) ? v["card"] : d.card,
    field: isNum(v["field"]) ? v["field"] : d.field,
  };
}

/** Reads one role palette: only string colors are kept. */
function readPalette(v: unknown): RolePalette | null {
  if (!isObj(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) if (typeof x === "string") out[k] = x;
  return out as unknown as RolePalette;
}

/** Reads the per-theme overrides; entries that are not full themes are dropped. */
function readBrand(v: unknown): Record<string, Theme> {
  const out: Record<string, Theme> = {};
  if (!isObj(v)) return out;
  for (const [k, t] of Object.entries(v)) {
    if (!has(THEMES, k) || !isObj(t)) continue;
    const light = readPalette(t["light"]);
    const dark = readPalette(t["dark"]);
    if (!light || !dark || typeof t["disp"] !== "string" || typeof t["body"] !== "string") continue;
    const th: Theme = { name: typeof t["name"] === "string" ? t["name"] : k, disp: t["disp"], body: t["body"], light, dark };
    if (t["mode"] === "light" || t["mode"] === "dark") th.mode = t["mode"];
    if (typeof t["btn"] === "string") th.btn = t["btn"];
    out[k] = th;
  }
  return out;
}

/** Reads and checks one node. Returns null if the shape is wrong. */
function readNode(v: unknown, depth = 0): Node | null {
  if (!isObj(v) || depth > 60) return null;
  if (typeof v["id"] !== "string" || !Array.isArray(v["t"]) || !Array.isArray(v["k"])) return null;
  if (!v["t"].every((t) => typeof t === "string")) return null;
  const k: Node[] = [];
  for (const c of v["k"]) {
    const n = readNode(c, depth + 1);
    if (!n) return null;
    k.push(n);
  }
  const node: Node = { id: v["id"], t: v["t"] as string[], k };
  if (typeof v["css"] === "string") node.css = v["css"];
  return node;
}

const idNum = (id: string): number => {
  const m = id.match(/^e(\d+)$/);
  return m ? +(m[1] as string) : 0;
};

function maxId(n: Node): number {
  return Math.max(idNum(n.id), ...n.k.map(maxId));
}

/** Accepts the saved format, and the reference's localStorage save (no `v`; maybe `brand`, `assets`, no `x`/`y`). */
export function deserialize(json: string): { ok: true; doc: Doc } | { ok: false; msg: string } {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    return { ok: false, msg: "that isn't valid JSON" };
  }
  if (!isObj(o)) return { ok: false, msg: "not a Griddle save" };
  if (o["v"] !== undefined && o["v"] !== 1) return { ok: false, msg: `unknown save version ${String(o["v"])}` };
  if (!Array.isArray(o["screens"])) return { ok: false, msg: "the save has no screens list" };

  const list: Placeable[] = [];
  let top = 0;
  for (const [i, raw] of o["screens"].entries()) {
    if (!isObj(raw)) return { ok: false, msg: `screen ${i + 1} is not an object` };
    const root = readNode(raw["root"]);
    if (!root) return { ok: false, msg: `screen ${i + 1} has no valid element tree` };
    const devIn = typeof raw["dev"] === "string" ? raw["dev"] : "";
    const preset = devIn === "mobile" ? DEVS["phone"] : has(DEVS, devIn) ? DEVS[devIn] : undefined;
    const base = preset ?? DEVS["phone"];
    const w = isNum(raw["w"]) ? raw["w"] : (base?.w ?? 390);
    const h = isNum(raw["h"]) ? raw["h"] : (base?.h ?? 844);
    const dev: Dev = preset ? preset.dev : devFor(w);
    top = Math.max(top, maxId(root), idNum(typeof raw["id"] === "string" ? raw["id"] : ""));
    list.push({
      id: typeof raw["id"] === "string" ? raw["id"] : root.id + "s",
      name: typeof raw["name"] === "string" && raw["name"] ? raw["name"] : `Screen ${i + 1}`,
      dev,
      w,
      h,
      x: isNum(raw["x"]) ? raw["x"] : undefined,
      y: isNum(raw["y"]) ? raw["y"] : undefined,
      root,
      ...(typeof raw["url"] === "string" && raw["url"] ? { url: raw["url"] } : {}),
    });
  }

  const data: Data = {};
  if (isObj(o["data"])) {
    for (const [k, v] of Object.entries(o["data"])) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") data[k] = v;
    }
  } else Object.assign(data, sampleData());

  const paths: Record<string, PathDef> = {};
  if (isObj(o["paths"])) {
    for (const [k, v] of Object.entries(o["paths"])) {
      if (isObj(v) && typeof v["d"] === "string") paths[k] = { d: v["d"], vb: typeof v["vb"] === "string" ? v["vb"] : "0 0 100 100" };
    }
  }

  const user = isObj(o["user"]) ? o["user"] : {};
  const style = readStyle(o["style"]);
  const brand = readBrand(o["brand"]);
  const assets = strMap(o["assets"]);
  const theme = typeof o["theme"] === "string" && has(THEMES, o["theme"]) ? o["theme"] : "fern";
  const uid = Math.max(isNum(o["uid"]) ? o["uid"] : 0, top);

  return {
    ok: true,
    doc: {
      screens: normScreens(placeScreens(list)),
      data,
      theme,
      dark: false,
      lofi: false,
      style,
      brand,
      assets,
      user: { pats: strMap(user["pats"]), kits: strMap(user["kits"]), css: typeof user["css"] === "string" ? user["css"] : "" },
      paths,
      uid,
    },
  };
}
