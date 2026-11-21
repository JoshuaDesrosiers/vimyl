import { parseVal, truthy } from "../data/cond";
import { screenBy } from "../data/run";
import { lex } from "../lang/lex";
import { clamp, has } from "../lang/num";
import { DEVS, PATHS, THEMES } from "../lang/tables";
import { pushUndo, redo, undo } from "../doc/history";
import type { Effect, EditorState, Log, Step } from "../doc/model";
import { defaultSel, draft, failStep, fernwayDoc, logOk, okStep, sampleDoc } from "../doc/model";
import { devFor, devKey, dropScreen, newScreen, screenOf } from "../doc/screens";
import { setUrl } from "../doc/edit";
import { matchSel, targets } from "../doc/select";
import { applyDiff, dupN, delN, wrap } from "../doc/tree";
import { defUser, kitFrom, mk, undefUser } from "../doc/user";

/** Help list: a command example and what it does. */
export const CMDS: readonly (readonly [string, string])[] = [
  [":sel ", "Select every element with all these classes"],
  [":sel chip | add r-md", "Select, then pipe a command"],
  [":add ", "Add classes to the selection"],
  [":rm ", "Remove classes from the selection"],
  [":set CART=3", "Set a data value"],
  [":toggle SHEET", "Flip a true/false"],
  [":inc CART", "Add 1"],
  [":data", "List data values"],
  [":run", "Run the prototype"],
  [":go Cart", "Jump to a screen"],
  [":lo", "Lo-fi"],
  [":hi", "Hi-fi"],
  [":dark", "Dark brand colors"],
  [":light", "Light brand colors"],
  [":theme fern", "Brand: Fern"],
  [":theme ember", "Brand: Ember"],
  [":theme tide", "Brand: Tide"],
  [":theme grape", "Brand: Grape"],
  [":theme plain", "Plain: standard light"],
  [":theme midnight", "Midnight: standard dark"],
  [":theme mono", "Brand: Mono"],
  [":theme paper", "Brand: Paper"],
  [":theme neon", "Brand: Neon, dark"],
  [":theme ocean", "Brand: Ocean"],
  [":theme rose", "Brand: Rose"],
  [":theme dusk", "Brand: Dusk, dark"],
  [":play", "Replay motion"],
  [":wrap row gap-3", "Wrap selection in a new box"],
  [":dup", "Duplicate"],
  [":del", "Delete"],
  [":undo", "Undo"],
  [":redo", "Redo"],
  [":new mobile", "New mobile screen"],
  [":new desktop", "New desktop screen"],
  [":state hov", "Preview hover"],
  [":fit", "Fit screens"],
  [":w", "Save in this browser"],
  [":e!", "Throw away changes and reload the sample"],
  [":e! fernway", "Load the plant-shop sample"],
  [":reg", "List recorded macros"],
  [":help", "How the keys work"],
  [":def hero-card col gap-4 p-6", "Make your own class"],
  [":def @promo banner + @cards", "Make your own kit"],
  [":mk hero-card", "Turn the selection's classes into one class (gm)"],
  [":kit promo", "Save the selection as a kit (gK)"],
  [":undef hero-card", "Remove one of yours"],
  [":draw squiggle", "Draw a stroke and keep it as path-squiggle (gd)"],
  [":path wave2 M0 50 C 30 0, 70 100, 100 50", "Type an SVG path"],
  [":unpath squiggle", "Remove one of your paths"],
  [":new tablet", "New tablet screen"],
  [":new canvas", "New design canvas"],
  [":new phone Checkout", "New phone screen with a name"],
  [":size 390x844", "Resize this screen"],
  [":size tablet", "Resize to a device"],
  [":size h+400", "Make it taller"],
  [":name Home", "Rename this screen"],
  [":url myapp.com/home", "Set this screen's address bar"],
  [":drop", "Delete this screen"],
];

/** The error for commands that need a screen when the document has none. */
export const NO_SCREENS = "add a screen first: :new phone";

const HELP =
  "NORMAL: h j k l walk · i edit · Tab or I inside · o after · O before · dd delete · yy copy · p paste after · P paste inside · x drop last class · . repeat · 3. repeat on 3 · u undo · / select · n N cycle · qa…q record · @a play · gr run · zz center";

/** Splits a line on `|`, except inside quotes. Empty parts are dropped. */
function splitPipes(v: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (const ch of v) {
    if (ch === '"') q = !q;
    if (ch === "|" && !q) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Runs a `|` pipeline of commands in order. It stops at the first one that fails. A leading `/x` means `sel x`. */
export function runPipeline(state: EditorState, line: string): Step {
  let cur = state;
  const logs: Log[] = [];
  const effects: Effect[] = [];
  let ok = true;
  for (const seg of splitPipes(line)) {
    const r = runCmd(cur, seg.replace(/^:/, "").trim());
    cur = r.state;
    logs.push(...r.logs);
    effects.push(...r.effects);
    if (!r.ok) {
      ok = false;
      break;
    }
  }
  return { state: cur, logs, effects, ok };
}

const withLog = (s: EditorState, text: string, tone: Log["tone"] = "ok", effects: Effect[] = []): Step =>
  okStep(s, [{ text, tone }], effects);

/** Runs one command, with the same arguments, results and log text as the reference. Never throws. */
export function runCmd(state: EditorState, line: string): Step {
  let src = line;
  if (src.startsWith("/")) src = "sel " + src.slice(1);
  const [c = "", ...a] = src.split(/\s+/);
  const arg = a.join(" ");

  switch (c) {
    case "sel":
    case "s": {
      const ids = matchSel(state.doc, arg);
      const s = draft(state);
      s.multi = ids;
      if (ids.length) s.sel = ids[0] as string;
      return okStep(s, [
        {
          text: ids.length ? `${ids.length} element${ids.length > 1 ? "s" : ""} with ${arg}` : `nothing has ${arg}`,
          tone: ids.length ? "ok" : "err",
        },
      ]);
    }
    case "add":
    case "rm": {
      if (!targets(state).length) return failStep(state, "select something first");
      const s = draft(state);
      pushUndo(s);
      const toks = lex(arg).filter((t) => !/^[>+^()]/.test(t));
      const add = c === "add" ? toks : [];
      const rm = c === "rm" ? toks : [];
      const T = targets(s);
      T.forEach((f) => applyDiff(f.node, add, rm));
      s.last = { k: "diff", add, rm };
      return withLog(s, `${c === "add" ? "added" : "removed"} ${arg} on ${T.length}`);
    }
    case "set": {
      const m = arg.match(/^([A-Za-z_]\w*)\s*=?\s*(.*)$/);
      if (!m) return failStep(state, "try :set CART=3");
      const s = draft(state);
      const v = parseVal(m[2] as string);
      s.doc.data[m[1] as string] = v;
      return withLog(s, `${m[1]} = ${JSON.stringify(v)}`);
    }
    case "toggle": {
      const s = draft(state);
      s.doc.data[arg] = !truthy(s.doc.data[arg]);
      return withLog(s, `${arg} = ${s.doc.data[arg]}`);
    }
    case "inc":
    case "dec": {
      const [k = "", n] = arg.split(/\s+/);
      const s = draft(state);
      const v = (+(s.doc.data[k] ?? 0) || 0) + (c === "inc" ? 1 : -1) * (+(n ?? "") || 1);
      s.doc.data[k] = v;
      return withLog(s, `${k} = ${v}`);
    }
    case "data": {
      const text = Object.entries(state.doc.data)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join("  ");
      return withLog(state, text || "no data yet", "info");
    }
    case "lo":
    case "hi":
    case "dark":
    case "light": {
      const s = draft(state);
      if (c === "lo") s.doc.lofi = true;
      else if (c === "hi") s.doc.lofi = false;
      else s.doc.dark = c === "dark";
      return okStep(s);
    }
    case "theme": {
      if (has(THEMES, arg)) {
        const s = draft(state);
        s.doc.theme = arg;
        const mode = THEMES[arg]?.mode;
        if (mode) s.doc.dark = mode === "dark";
        return okStep(s);
      }
      return failStep(state, "themes: " + Object.keys(THEMES).join(", "));
    }
    case "play":
      return okStep(state, [], [{ kind: "play" }]);
    case "fit":
      return okStep(state, [], [{ kind: "fit" }]);
    case "dup":
      return dupN(state, 1);
    case "del":
      return delN(state, 1);
    case "undo":
      return undo(state);
    case "redo":
      return redo(state);
    case "state": {
      if (arg === "idle" || arg === "hov" || arg === "prs" || arg === "on") {
        const s = draft(state);
        s.state = arg;
        return okStep(s);
      }
      return failStep(state, "states: idle, hov, prs, on");
    }
    case "wrap":
      return wrap(state, arg);
    case "go": {
      if (!state.doc.screens.length) return failStep(state, NO_SCREENS);
      const sc = screenBy(state.doc, arg);
      if (!sc) return failStep(state, `no screen called ${arg}`);
      const s = draft(state);
      s.sel = sc.root.id;
      s.multi = [];
      return okStep(s, [], [{ kind: "center" }]);
    }
    case "run": {
      if (!state.doc.screens.length) return failStep(state, NO_SCREENS);
      const sc = arg ? screenBy(state.doc, arg) : null;
      const shown = sc ?? screenOf(state);
      return okStep(state, shown ? [logOk(`▶ running from ${shown.name}`)] : [], [{ kind: "run", screenId: sc ? sc.id : null }]);
    }
    case "new": {
      const w = arg.split(/\s+/).filter(Boolean);
      const k = (w.shift() || "phone").toLowerCase();
      return newScreen(state, k, w.join(" "));
    }
    case "size":
      return sizeCmd(state, arg);
    case "name": {
      const sc = screenOf(state);
      if (!sc) return failStep(state, NO_SCREENS);
      const nm = arg.replace(/^"|"$/g, "").trim();
      if (!nm) return withLog(state, `this screen is called ${sc.name}`, "info");
      const s = draft(state);
      pushUndo(s);
      const t = s.doc.screens.find((x) => x.id === sc.id);
      if (t) t.name = nm;
      return withLog(s, `renamed ${sc.name} to ${nm}`);
    }
    case "url": {
      const sc = screenOf(state);
      if (!sc) return failStep(state, NO_SCREENS);
      return setUrl(state, sc.id, arg);
    }
    case "def":
    case "ab": {
      const m = arg.match(/^(@?)([a-z][a-z0-9-]*)\s*=?\s*(.*)$/);
      if (!m) return failStep(state, "try :def hero-card col gap-4 p-6");
      return defUser(state, m[2] as string, m[3] as string, !!m[1]);
    }
    case "undef":
    case "unab":
      return undefUser(state, arg);
    case "draw":
      return drawCmd(state, arg);
    case "path": {
      const m = arg.match(/^([a-z][a-z0-9-]*)\s+(.+)$/);
      if (!m || !/^[Mm]/.test(m[2] as string)) return failStep(state, "try :path wave2 M0 50 C 30 0, 70 100, 100 50");
      const s = draft(state);
      s.doc.paths[m[1] as string] = { d: m[2] as string, vb: "0 0 100 100" };
      return withLog(s, `path-${m[1]} ready`);
    }
    case "unpath": {
      if (!has(state.doc.paths, arg)) return failStep(state, `${arg} isn't one of your paths`);
      const s = draft(state);
      delete s.doc.paths[arg];
      return withLog(s, `removed path-${arg}`);
    }
    case "mk":
      return mk(state, arg);
    case "kit":
      return kitFrom(state, arg);
    case "drop": {
      if (!state.doc.screens.length) return failStep(state, "no screens to delete");
      const sc = arg ? screenBy(state.doc, arg) : screenOf(state);
      if (!sc) return failStep(state, `no screen called ${arg}`);
      return dropScreen(state, sc.id);
    }
    case "w":
      return withLog(state, "saved in this browser", "ok", [{ kind: "save" }]);
    case "e!": {
      const which = arg.toLowerCase();
      if (which && which !== "fernway") return failStep(state, "try :e! or :e! fernway");
      const s = draft(state);
      s.doc = which ? fernwayDoc() : sampleDoc();
      s.sel = defaultSel(s.doc);
      s.multi = [];
      s.undo = [];
      s.redo = [];
      return withLog(s, which ? "loaded the Fernway plant shop" : "reloaded the sample", "ok", [{ kind: "reset" }, { kind: "fit" }]);
    }
    case "reg": {
      const r = Object.entries(state.vim.macros);
      return withLog(
        state,
        r.length ? r.map(([k, v]) => `@${k}: ${v.length} steps`).join("  ") : "no macros yet. Record one with qa … q",
        "info",
      );
    }
    case "q":
    case "q!":
    case "wq":
      return withLog(state, "Nothing to quit. You're home.");
    case "help":
      return withLog(state, HELP, "info");
    default:
      return failStep(state, `not a command: ${c}`);
  }
}

/** `:size`: `390x844`, a device name, `w+200`, `h-100`, `w500`. With no argument it reports the current size. */
function sizeCmd(state: EditorState, arg: string): Step {
  const cur = screenOf(state);
  if (!cur) return failStep(state, NO_SCREENS);
  if (!arg) return withLog(state, `${cur.name} is ${cur.w}×${cur.h}`, "info");
  const preset = arg === "mobile" || has(DEVS, arg);
  const dims = arg.match(/^(\d+)\s*[x×*, ]\s*(\d+)$/);
  const delta = arg.match(/^([wh])\s*([+-]?)(\d+)$/);
  if (!preset && !dims && !delta) return failStep(state, "try :size 390x844, :size tablet or :size h+200");
  const s = draft(state);
  pushUndo(s);
  const sc = s.doc.screens.find((x) => x.id === cur.id);
  if (!sc) return failStep(state, "no screens");
  if (preset) {
    const P = DEVS[devKey(arg === "mobile" ? "phone" : arg)] ?? DEVS["phone"];
    if (P) {
      sc.w = P.w;
      sc.h = P.h;
      sc.dev = P.dev;
    }
  } else if (dims) {
    sc.w = clamp(+(dims[1] as string), 200, 3000);
    sc.h = clamp(+(dims[2] as string), 200, 4000);
  } else if (delta) {
    const key = delta[1] === "w" ? "w" : "h";
    const v = +(delta[3] as string);
    sc[key] = clamp(delta[2] === "+" ? sc[key] + v : delta[2] === "-" ? sc[key] - v : v, 200, 4000);
  }
  if (sc.dev !== "canvas" && !has(DEVS, arg)) sc.dev = devFor(sc.w);
  return withLog(s, `${sc.name} is now ${sc.w}×${sc.h}`);
}

/** `:draw name`: checks the name and asks the studio to start a stroke. */
function drawCmd(state: EditorState, arg: string): Step {
  let name = arg.trim().replace(/^path-/, "");
  if (!name) {
    let i = 1;
    while (has(PATHS, "stroke" + i) || has(state.doc.paths, "stroke" + i)) i++;
    name = "stroke" + i;
  }
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return failStep(state, "path names are lowercase, like squiggle");
  if (has(PATHS, name)) return failStep(state, `${name} is a built-in path`);
  return withLog(state, `draw path-${name} on any screen · Esc cancels`, "info", [{ kind: "draw", name }]);
}
