/**
 * Autocomplete of `.grd` source: declaration and node keywords, component types, the fields of the component block the cursor is
 * in, view model paths after `bind`, `when` and `on`, palette characters after `fill=` and `color=`, sprite, font, timeline,
 * state and node names where the grammar wants one. A pure function of the text before the cursor and the parsed file, so it is
 * tested without an editor; `grd-complete-source.ts` adapts it to CodeMirror.
 */
import { animatableProps, BUILTIN_FONT, printValue, type ComponentSchema, type FieldSchema, type FileNode, type NodeType, type SceneNode } from "@griddle/lang";

/** One suggestion. */
export interface Suggestion {
  label: string;
  /** What kind of thing it is (CodeMirror's completion `type`). */
  type: "keyword" | "class" | "property" | "variable" | "constant" | "text" | "function";
  /** A short note shown beside the label: a type, a category, a default. */
  detail?: string;
  /** What is inserted when it differs from `label`. */
  apply?: string;
  /** Higher sorts first. */
  boost?: number;
}

/** What the completion needs to know. */
export interface CompletionInput {
  text: string;
  /** The cursor offset. */
  pos: number;
  /** The last file that parsed, for names (sprites, view models, nodes, fonts). May be older than `text`. */
  file: FileNode | null;
  /** Component schemas by type (built-ins and scripts). */
  schemas: ReadonlyMap<string, ComponentSchema>;
}

/** Where completion starts replacing, and what it offers. */
export interface Completion {
  from: number;
  items: Suggestion[];
}

const DECLS = ["palette", "sprite", "font", "nineslice", "viewmodel", "script", "artboard", "prefab", "timeline", "machine"];
const NODES: readonly NodeType[] = ["camera", "rect", "sprite", "nineslice", "text", "progress", "group"];
const VM_TYPES = ["number", "text", "bool", "trigger"];

/** An open block: the word that owns it (a declaration or node keyword, or a component type) and its head line. */
interface Open {
  owner: string;
  /** The first word of the line that opened the block. */
  head: string;
  /** The text of that line after the first word. */
  line: string;
}

/** The blocks open at `pos`, outermost first, skipping strings and comments. */
function openBlocks(text: string, pos: number): Open[] {
  const stack: Open[] = [];
  let lineStart = 0;
  let i = 0;
  while (i < pos) {
    const c = text.charCodeAt(i);
    if (c === 10) {
      lineStart = i + 1;
      i++;
    } else if (c === 47 && text.charCodeAt(i + 1) === 47) {
      while (i < pos && text.charCodeAt(i) !== 10) i++;
    } else if (c === 34) {
      i++;
      while (i < pos && text.charCodeAt(i) !== 34 && text.charCodeAt(i) !== 10) i += text.charCodeAt(i) === 92 ? 2 : 1;
      i++;
    } else if (c === 123) {
      const line = text.slice(lineStart, i).trim();
      // The component type is the last PascalCase word before the brace on its line; otherwise the line's first word owns the block.
      const words = line.split(/\s+/).filter((w) => w !== "" && w !== "disabled");
      const last = words[words.length - 1] ?? "";
      const first = words[0] ?? "";
      const isComponent = /^[A-Z][A-Za-z0-9_]*$/.test(last) && words.length === 1;
      stack.push({ owner: isComponent ? last : first, head: first, line: words.slice(1).join(" ") });
      i++;
    } else if (c === 125) {
      stack.pop();
      i++;
    } else i++;
  }
  return stack;
}

/** Names of the declared things of a file. */
function names(file: FileNode | null): { sprites: string[]; fonts: string[]; palettes: { name: string; chars: string[] }[]; viewModels: { name: string; props: { name: string; type: string }[] }[]; timelines: string[]; prefabs: string[]; nodes: Map<string, NodeType> } {
  const out = { sprites: [] as string[], fonts: [BUILTIN_FONT], palettes: [] as { name: string; chars: string[] }[], viewModels: [] as { name: string; props: { name: string; type: string }[] }[], timelines: [] as string[], prefabs: [] as string[], nodes: new Map<string, NodeType>() };
  if (file === null) return out;
  const visit = (nodes: readonly SceneNode[]): void => {
    for (const n of nodes) {
      out.nodes.set(n.id, n.nodeType);
      visit(n.children);
    }
  };
  for (const d of file.decls) {
    if (d.kind === "sprite") out.sprites.push(d.name);
    else if (d.kind === "font") out.fonts.push(d.name);
    else if (d.kind === "palette") out.palettes.push({ name: d.name, chars: d.entries.map((e) => e.char) });
    else if (d.kind === "viewmodel") out.viewModels.push({ name: d.name, props: d.props.map((p) => ({ name: p.name, type: p.type })) });
    else if (d.kind === "timeline") out.timelines.push(d.name);
    else if (d.kind === "prefab") {
      out.prefabs.push(d.name);
      visit(d.children);
    } else if (d.kind === "artboard") visit(d.nodes);
  }
  return out;
}

/** The fields of the component block at `pos` that are already written. */
function writtenKeys(text: string, pos: number): Set<string> {
  let depth = 0;
  let start = pos;
  for (let i = pos - 1; i >= 0; i--) {
    const c = text.charCodeAt(i);
    if (c === 125) depth++;
    else if (c === 123) {
      if (depth === 0) {
        start = i + 1;
        break;
      }
      depth--;
    }
  }
  let end = pos;
  depth = 0;
  for (let i = pos; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 123) depth++;
    else if (c === 125) {
      if (depth === 0) {
        end = i;
        break;
      }
      depth--;
    }
    end = i + 1;
  }
  const keys = new Set<string>();
  for (const m of text.slice(start, end).matchAll(/(?:^|[\s{])([A-Za-z_][A-Za-z0-9_]*)\s*:/g)) keys.add(m[1]!);
  return keys;
}

function fieldSuggestion(f: FieldSchema): Suggestion {
  const def = f.default.t === "list" ? "[]" : f.default.t === "str" ? "\"\"" : printValue(f.default);
  return { label: f.key, type: "property", detail: `${f.type} = ${def}`, apply: `${f.key}: ${def}` };
}

/** The values a field of this type can take, as suggestions. */
function valueSuggestions(f: FieldSchema, info: ReturnType<typeof names>): Suggestion[] {
  switch (f.type) {
    case "bool":
      return [{ label: "true", type: "constant" }, { label: "false", type: "constant" }];
    case "enum":
      return (f.options ?? []).map((o) => ({ label: o, type: "constant" as const }));
    case "color":
      return info.palettes.flatMap((p) => p.chars.map((c) => ({ label: c, type: "constant" as const, detail: p.name })));
    case "node":
      return [...info.nodes.keys()].map((n) => ({ label: n, type: "variable" as const, detail: info.nodes.get(n) ?? "node" }));
    case "prefab":
      return info.prefabs.map((n) => ({ label: n, type: "class" as const }));
    case "data":
      return info.viewModels.map((v) => ({ label: v.name, type: "class" as const, detail: "view model" }));
    default:
      return [];
  }
}

/** The word (letters, digits, `_` and `.`) ending at `pos`. */
function wordBefore(text: string, pos: number): { from: number; word: string } {
  let from = pos;
  while (from > 0 && /[A-Za-z0-9_.]/.test(text.charAt(from - 1))) from--;
  return { from, word: text.slice(from, pos) };
}

/**
 * The suggestions at the cursor, or `null` when there is nothing to offer (inside a comment, a string that is not a template, a
 * grid, or a palette body).
 *
 * @example
 * completionsAt({ text: "griddle 1\nart", pos: 13, file: null, schemas }); // { from: 10, items: [{ label: "artboard", ... }] }
 */
export function completionsAt(input: CompletionInput): Completion | null {
  const { text, pos, file, schemas } = input;
  const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
  const before = text.slice(lineStart, pos);
  if (/\/\/[^\n]*$/.test(before)) return null;
  const quotes = (before.match(/(?<!\\)"/g) ?? []).length;
  const stack = openBlocks(text, pos);
  const top = stack[stack.length - 1];
  const info = names(file);
  const { from, word } = wordBefore(text, pos);
  const sw = (items: Suggestion[], at = from): Completion | null => (items.length > 0 ? { from: at, items } : null);

  // A template string: `bind "SCORE {Player.sc`.
  if (quotes % 2 === 1) {
    const open = before.lastIndexOf("{");
    if (open >= 0 && before.indexOf("}", open) < 0 && /\bbind\s+"/.test(before)) return sw(vmPaths(info));
    return null;
  }
  if (top !== undefined && (top.owner === "palette" || ((top.owner === "sprite" || top.owner === "font") && stack.length === 1))) return null;

  // After `fill=`, `color=`, `bg=`: a palette character.
  if (/\b(fill|color|bg)=\S*$/.test(before)) {
    const eq = before.lastIndexOf("=");
    return sw(info.palettes.flatMap((p) => p.chars.map((c) => ({ label: c, type: "constant" as const, detail: p.name }))), lineStart + eq + 1);
  }
  if (/\bfont=\S*$/.test(before)) return sw(info.fonts.map((f) => ({ label: f, type: "class" as const })), lineStart + before.lastIndexOf("=") + 1);
  if (/\bpalette=\S*$/.test(before)) return sw(info.palettes.map((p) => ({ label: p.name, type: "class" as const })), lineStart + before.lastIndexOf("=") + 1);
  if (/\balign\s+\w*$/.test(before)) return sw(["left", "center", "right"].map((a) => ({ label: a, type: "constant" as const })));
  if (/\bblend=\w*$/.test(before)) return sw(["normal", "add", "multiply", "screen"].map((a) => ({ label: a, type: "constant" as const })), lineStart + before.lastIndexOf("=") + 1);

  // Component fields.
  if (top !== undefined && /^[A-Z]/.test(top.owner)) {
    const schema = schemas.get(top.owner);
    // `key: va|` is a value; after a finished value (or a brace) the next word is a field.
    const colon = /(?:^|[{\s])([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(\S*)$/.exec(before);
    if (schema !== undefined && colon !== null) {
      const f = schema.fields.find((x) => x.key === colon[1]);
      return f === undefined ? null : sw(valueSuggestions(f, info));
    }
    if (schema !== undefined && /(^|[{\s])[A-Za-z_]*$/.test(before)) {
      const have = writtenKeys(text, pos);
      return sw(schema.fields.filter((f) => !have.has(f.key)).map(fieldSuggestion));
    }
    return null;
  }

  // Expressions.
  if (/\b(bind|when|on)\s+[^"]*$/.test(before)) return sw(vmPaths(info));
  if (/\b(and|or|not)\s+\w*$/.test(before) && top?.owner === "machine") return sw(vmPaths(info));

  // The name a sprite node, a nineslice or a progress node draws.
  if (/\b(sprite|nineslice|progress)\s+\w+\s*:\s*\w*$/.test(before) || /^\s*prefab\s+\w+\s*:\s*\w*$/.test(before)) return sw(info.sprites.map((s) => ({ label: s, type: "class" as const, detail: "sprite" })));
  if (/\bplay\s+\w*$/.test(before)) return sw(info.timelines.map((s) => ({ label: s, type: "class" as const, detail: "timeline" })));

  // Machine bodies: states.
  if (top?.owner === "machine") {
    const states = [...text.matchAll(/\bstate\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]!);
    if (/\binitial\s+\w*$/.test(before) || /->\s*\w*$/.test(before)) return sw(states.map((s) => ({ label: s, type: "variable" as const, detail: "state" })));
    if (/^\s*\w*$/.test(before)) return sw([...["initial", "state"].map((k) => ({ label: k, type: "keyword" as const })), ...states.map((s) => ({ label: s, type: "variable" as const, detail: "state" }))]);
    if (/->\s*\w+\s+\w*$/.test(before)) return sw(["when", "on", "after"].map((k) => ({ label: k, type: "keyword" as const })));
    return null;
  }

  // Timelines: `node.prop`.
  if (top?.owner === "timeline") {
    const dot = /^\s*(\w+)\.(\w*)$/.exec(before);
    if (dot !== null) {
      const type = info.nodes.get(dot[1]!);
      const props = type === undefined ? [] : animatableProps(type);
      return sw(props.map((p) => ({ label: p.prop, type: "property" as const, detail: p.kind })), lineStart + before.length - dot[2]!.length);
    }
    if (/^\s*\w*$/.test(before)) return sw([...info.nodes.entries()].map(([id, t]) => ({ label: id, type: "variable" as const, detail: t })));
    return null;
  }

  // View models: `name: type`.
  if (top?.owner === "viewmodel" && /:\s*\w*$/.test(before)) return sw(VM_TYPES.map((t) => ({ label: t, type: "keyword" as const })));

  // Artboard and prefab bodies, at the start of an item: node keywords and component types.
  if (top !== undefined && (top.owner === "artboard" || top.owner === "prefab" || NODES.includes(top.owner as NodeType)) && /^\s*[A-Za-z0-9_]*$/.test(before)) {
    const items: Suggestion[] = [];
    if (/^[A-Z]/.test(word) || word === "") {
      for (const s of schemas.values()) items.push({ label: s.type, type: "class", detail: s.category, apply: `${s.type} { }`, boost: 1 });
    }
    if (!/^[A-Z]/.test(word)) items.push(...NODES.map((n) => ({ label: n, type: "keyword" as const })), { label: "physics", type: "keyword" as const });
    return sw(items);
  }

  // The top level: declaration keywords.
  if (stack.length === 0 && /^\s*[a-z]*$/.test(before)) return sw(DECLS.map((k) => ({ label: k, type: "keyword" as const })));
  return null;
}

/** `Player.hp`, `Player.name`, ... for every view model property. */
function vmPaths(info: ReturnType<typeof names>): Suggestion[] {
  return info.viewModels.flatMap((v) => v.props.map((p) => ({ label: `${v.name}.${p.name}`, type: "variable" as const, detail: p.type })));
}
