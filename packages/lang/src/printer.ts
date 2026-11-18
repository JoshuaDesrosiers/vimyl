/**
 * Canonical printer for `.grd` ASTs.
 *
 * Output is deterministic so files diff cleanly: 2-space indent, one blank line between
 * declarations (consecutive `script` and `nineslice` lines stay together and `nineslice`
 * names are aligned), aligned palette entries, timeline tracks and machine columns, and
 * components printed one per line with fields separated by two spaces.
 *
 * With a schema registry the printer writes only the component fields that differ from the
 * schema defaults, in schema order. Fields the schema does not know are kept after them.
 * Without a registry (or for unknown component types) every present field is printed as written.
 */
import type {
  ArtboardNode,
  PhysicsNode,
  ComponentFieldNode,
  ComponentNode,
  Expr,
  FileNode,
  FontNode,
  MachineNode,
  NineSliceNode,
  PaletteNode,
  PrefabNode,
  SceneNode,
  SpriteNode,
  TimelineNode,
  TransitionTrigger,
  Value,
  ViewModelNode,
} from "./ast";
import { valuesEqual, type SchemaRegistry } from "./schema";
import { GRD_VERSION } from "./version";

/**
 * Formats a number so the lexer reads it back as the same number.
 *
 * @example
 * formatNumber(0.18); // "0.18"
 */
export function formatNumber(n: number): string {
  if (Object.is(n, -0)) return "-0";
  if (Number.isNaN(n)) return "0";
  if (n === Infinity) return "1e999";
  if (n === -Infinity) return "-1e999";
  return String(n);
}

/** Quotes a string with the escapes the lexer understands. With `braces`, `{` and `}` are doubled for templates. */
function quote(s: string, braces: boolean): string {
  let out = '"';
  let run = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    let rep: string | null = null;
    if (c === 34) rep = '\\"';
    else if (c === 92) rep = "\\\\";
    else if (c === 10) rep = "\\n";
    else if (c === 9) rep = "\\t";
    else if (c === 13) rep = "\\r";
    else if (c < 32 || c === 127) rep = `\\u{${c.toString(16)}}`;
    else if (braces && c === 123) rep = "{{";
    else if (braces && c === 125) rep = "}}";
    if (rep !== null) {
      out += s.slice(run, i) + rep;
      run = i + 1;
    }
  }
  return out + s.slice(run) + '"';
}

/**
 * Prints a literal value.
 *
 * @example
 * printValue({ t: "vec", x: 10, y: 42 }); // "10,42"
 */
export function printValue(v: Value): string {
  switch (v.t) {
    case "num":
      return formatNumber(v.v);
    case "bool":
      return v.v ? "true" : "false";
    case "ident":
      return v.v;
    case "str":
      return quote(v.v, false);
    case "vec":
      return `${formatNumber(v.x)},${formatNumber(v.y)}`;
    case "list": {
      let out = "[";
      for (let i = 0; i < v.items.length; i++) {
        if (i > 0) out += ", ";
        out += printValue(v.items[i]!);
      }
      return out + "]";
    }
  }
}

const PREC_OR = 1;
const PREC_AND = 2;
const PREC_NOT = 3;
const PREC_CMP = 4;
const PREC_ADD = 5;
const PREC_MUL = 6;
const PREC_NEG = 7;

function binaryPrec(op: string): number {
  switch (op) {
    case "or":
      return PREC_OR;
    case "and":
      return PREC_AND;
    case "+":
    case "-":
      return PREC_ADD;
    case "*":
    case "/":
    case "%":
      return PREC_MUL;
    default:
      return PREC_CMP;
  }
}

/**
 * Prints an expression with the fewest parentheses that keep its structure.
 *
 * @example
 * printExpr(binary("*", binary("+", a, b), c)); // "(a + b) * c"
 */
export function printExpr(e: Expr, min = 0): string {
  switch (e.kind) {
    case "num":
      return formatNumber(e.value);
    case "bool":
      return e.value ? "true" : "false";
    case "str":
      return quote(e.value, true);
    case "path":
      return e.segments.join(".");
    case "template": {
      let out = '"';
      for (const part of e.parts) {
        if (part.kind === "text") out += quote(part.value, true).slice(1, -1);
        else out += `{${part.path.segments.join(".")}}`;
      }
      return out + '"';
    }
    case "unary": {
      if (e.op === "not") {
        const s = `not ${printExpr(e.operand, PREC_NOT)}`;
        return PREC_NOT < min ? `(${s})` : s;
      }
      const op = e.operand;
      const nonNegLiteral = op.kind === "num" && !(op.value < 0) && !Object.is(op.value, -0);
      const s = nonNegLiteral ? `-(${printExpr(op)})` : `-${printExpr(op, PREC_NEG)}`;
      return PREC_NEG < min ? `(${s})` : s;
    }
    case "binary": {
      const p = binaryPrec(e.op);
      const s = `${printExpr(e.left, p)} ${e.op} ${printExpr(e.right, p + 1)}`;
      return p < min ? `(${s})` : s;
    }
  }
}

function printTrigger(t: TransitionTrigger): string {
  switch (t.kind) {
    case "when":
      return `when ${printExpr(t.expr)}`;
    case "on":
      return `on ${t.path.segments.join(".")}`;
    case "afterEnd":
      return "after end";
    case "afterMs":
      return `after ${formatNumber(t.ms)}ms`;
  }
}

function pad(s: string, width: number): string {
  return s.length >= width ? s : s + " ".repeat(width - s.length);
}

class Printer {
  lines: string[] = [];

  constructor(readonly registry: SchemaRegistry | undefined) {}

  comments(list: readonly string[], indent: string): void {
    for (const c of list) this.lines.push(`${indent}//${c}`);
  }

  file(f: FileNode): string {
    this.comments(f.headerComments, "");
    this.lines.push(`griddle ${f.version ?? GRD_VERSION}`);
    const decls = f.decls;
    let sliceWidth = 0;
    for (let i = 0; i < decls.length; i++) {
      const d = decls[i]!;
      const prev = i > 0 ? decls[i - 1]! : null;
      const grouped = prev !== null && prev.kind === d.kind && (d.kind === "script" || d.kind === "nineslice");
      if (!grouped) this.lines.push("");
      if (d.kind === "nineslice" && !grouped) {
        sliceWidth = 0;
        for (let j = i; j < decls.length && decls[j]!.kind === "nineslice"; j++) {
          sliceWidth = Math.max(sliceWidth, (decls[j] as NineSliceNode).sprite.length);
        }
      }
      switch (d.kind) {
        case "palette":
          this.palette(d);
          break;
        case "sprite":
          this.sprite(d);
          break;
        case "font":
          this.font(d);
          break;
        case "nineslice":
          this.nineslice(d, sliceWidth);
          break;
        case "viewmodel":
          this.viewmodel(d);
          break;
        case "script":
          this.comments(d.comments, "");
          this.lines.push(`script ${quote(d.path, false)}`);
          break;
        case "artboard":
          this.artboard(d);
          break;
        case "prefab":
          this.prefab(d);
          break;
        case "timeline":
          this.timeline(d);
          break;
        case "machine":
          this.machine(d);
          break;
      }
    }
    if (f.trailingComments.length > 0) {
      this.lines.push("");
      this.comments(f.trailingComments, "");
    }
    return this.lines.join("\n") + "\n";
  }

  palette(p: PaletteNode): void {
    this.comments(p.comments, "");
    this.lines.push(`palette ${p.name} {`);
    for (const e of p.entries) {
      this.comments(e.comments, "  ");
      this.lines.push(`  ${e.char}  ${e.color}`);
    }
    this.comments(p.trailingComments, "  ");
    this.lines.push("}");
  }

  sprite(s: SpriteNode): void {
    this.comments(s.comments, "");
    let head = `sprite ${s.name} ${formatNumber(s.width)}x${formatNumber(s.height)}`;
    if (s.palette !== null) head += ` palette=${s.palette}`;
    if (s.fps !== null) head += ` fps=${formatNumber(s.fps)}`;
    if (s.from !== null) {
      this.lines.push(`${head} from ${quote(s.from, false)}`);
      return;
    }
    this.lines.push(`${head} {`);
    for (let f = 0; f < s.frames.length; f++) {
      if (f > 0) this.lines.push("  ---");
      for (const row of s.frames[f]!.rows) this.lines.push(`  ${row}`);
    }
    this.comments(s.trailingComments, "  ");
    this.lines.push("}");
  }

  font(f: FontNode): void {
    this.comments(f.comments, "");
    let head = `font ${f.name} ${formatNumber(f.width)}x${formatNumber(f.height)}`;
    if (f.palette !== null) head += ` palette=${f.palette}`;
    if (f.advance !== null) head += ` advance=${formatNumber(f.advance)}`;
    this.lines.push(`${head} {`);
    for (const g of f.glyphs) {
      this.comments(g.comments, "  ");
      this.lines.push(`  --- ${quote(g.char, false)}`);
      for (const row of g.rows) this.lines.push(`  ${row}`);
    }
    this.comments(f.trailingComments, "  ");
    this.lines.push("}");
  }

  nineslice(n: NineSliceNode, width: number): void {
    this.comments(n.comments, "");
    let body = `top ${formatNumber(n.top)} right ${formatNumber(n.right)} bottom ${formatNumber(n.bottom)} left ${formatNumber(n.left)}`;
    if (n.fill !== null) body += ` fill ${n.fill}`;
    if (n.trailingComments.length === 0) {
      this.lines.push(`nineslice ${pad(n.sprite, width)} { ${body} }`);
      return;
    }
    this.lines.push(`nineslice ${n.sprite} {`);
    this.lines.push(`  ${body}`);
    this.comments(n.trailingComments, "  ");
    this.lines.push("}");
  }

  viewmodel(vm: ViewModelNode): void {
    this.comments(vm.comments, "");
    this.lines.push(`viewmodel ${vm.name} {`);
    for (const p of vm.props) {
      this.comments(p.comments, "  ");
      let line = `  ${p.name}: ${p.type}`;
      if (p.default !== null) line += ` = ${printValue(p.default)}`;
      if (p.range !== null) line += ` range ${formatNumber(p.range.min)}..${formatNumber(p.range.max)}`;
      this.lines.push(line);
    }
    this.comments(vm.trailingComments, "  ");
    this.lines.push("}");
  }

  artboard(a: ArtboardNode): void {
    this.comments(a.comments, "");
    let head = `artboard ${a.name} ${formatNumber(a.width)}x${formatNumber(a.height)}`;
    if (a.fit !== undefined && a.fit !== null) head += a.fit > 0 ? ` fit pad=${formatNumber(a.fit)}` : " fit";
    if (a.bg !== null) head += ` bg=${a.bg}`;
    if (a.label !== null) head += ` label=${quote(a.label, false)}`;
    this.lines.push(`${head} {`);
    if (a.physics !== null) this.physics(a.physics);
    for (const n of a.nodes) this.node(n, "  ");
    this.comments(a.trailingComments, "  ");
    this.lines.push("}");
  }

  physics(p: PhysicsNode): void {
    this.comments(p.comments, "  ");
    const parts: string[] = [];
    if (p.gravity !== null) parts.push(`gravity ${formatNumber(p.gravity.x)},${formatNumber(p.gravity.y)}`);
    if (p.scale !== null) parts.push(`scale ${formatNumber(p.scale)}`);
    if (p.rate !== null) parts.push(`rate ${formatNumber(p.rate)}`);
    if (p.layers !== null) parts.push(`layers [${p.layers.join(", ")}]`);
    if (p.deterministic !== null) parts.push(`deterministic ${p.deterministic}`);
    if (p.trailingComments.length === 0) {
      this.lines.push(parts.length === 0 ? "  physics { }" : `  physics { ${parts.join("  ")} }`);
      return;
    }
    this.lines.push("  physics {");
    for (const part of parts) this.lines.push(`    ${part}`);
    this.comments(p.trailingComments, "    ");
    this.lines.push("  }");
  }

  prefab(p: PrefabNode): void {
    this.comments(p.comments, "");
    this.lines.push(`prefab ${p.name}: ${p.sprite} {`);
    for (const c of p.components) this.component(c, "  ");
    for (const n of p.children) this.node(n, "  ");
    this.comments(p.trailingComments, "  ");
    this.lines.push("}");
  }

  node(n: SceneNode, indent: string): void {
    this.comments(n.comments, indent);
    const p = n.props;
    let head = `${n.nodeType} ${n.id}`;
    const at = p.at;
    const size = p.size;
    const sprite = p.sprite;
    const atText = at !== undefined && at.t === "vec" ? ` at ${printValue(at)}` : "";
    const pad = p.pad;
    const sizeText =
      size !== undefined && size.t === "vec"
        ? ` size ${formatNumber(size.x)}x${formatNumber(size.y)}`
        : size !== undefined && size.t === "ident" && size.v === "fit"
          ? ` size fit${pad !== undefined && pad.t === "vec" ? ` pad=${formatNumber(pad.x)},${formatNumber(pad.y)}` : ""}`
          : "";
    const spriteText = sprite !== undefined ? `: ${printValue(sprite)}` : "";
    const bindText = n.bind !== null ? ` bind ${printExpr(n.bind)}` : "";
    switch (n.nodeType) {
      case "camera":
      case "group":
        break;
      case "rect":
        head += atText + sizeText;
        if (p.fill !== undefined) head += ` fill=${printValue(p.fill)}`;
        break;
      case "sprite":
        // Shorthand when the id is the sprite name; otherwise `sprite id: name at X,Y`.
        if (sprite !== undefined && !(sprite.t === "ident" && sprite.v === n.id)) head += spriteText;
        head += atText;
        break;
      case "nineslice":
        head += spriteText + atText + sizeText;
        break;
      case "text":
        head += atText;
        if (p.text !== undefined) head += ` ${printValue(p.text)}`;
        if (p.align !== undefined) head += ` align ${printValue(p.align)}`;
        if (p.color !== undefined) head += ` color=${printValue(p.color)}`;
        if (p.font !== undefined) head += ` font=${printValue(p.font)}`;
        if (p.size !== undefined) head += ` size=${printValue(p.size)}`;
        head += bindText;
        break;
      case "progress":
        head += spriteText + bindText;
        break;
    }
    if (p.frame !== undefined) head += ` frame=${printValue(p.frame)}`;
    if (p.clip !== undefined && p.clip.t === "bool" && p.clip.v) head += " clip";
    if (p.opacity !== undefined) head += ` opacity=${printValue(p.opacity)}`;
    if (p.blend !== undefined) head += ` blend=${printValue(p.blend)}`;
    if (n.components.length === 0 && n.children.length === 0 && n.trailingComments.length === 0) {
      this.lines.push(indent + head);
      return;
    }
    this.lines.push(`${indent}${head} {`);
    const inner = indent + "  ";
    for (const c of n.components) this.component(c, inner);
    for (const child of n.children) this.node(child, inner);
    this.comments(n.trailingComments, inner);
    this.lines.push(`${indent}}`);
  }

  component(c: ComponentNode, indent: string): void {
    this.comments(c.comments, indent);
    const fields = this.fieldsToPrint(c);
    let line = `${indent}${c.type}`;
    if (c.disabled) line += " disabled";
    if (c.trailingComments.length > 0 || fields.some((f) => f.comments.length > 0)) {
      // Comments need their own lines, so the block is written one field per line.
      this.lines.push(`${line} {`);
      const inner = indent + "  ";
      for (const f of fields) {
        this.comments(f.comments, inner);
        this.lines.push(`${inner}${f.key}: ${printValue(f.value)}`);
      }
      this.comments(c.trailingComments, inner);
      this.lines.push(`${indent}}`);
      return;
    }
    if (fields.length === 0) line += " { }";
    else line += ` { ${fields.map((f) => `${f.key}: ${printValue(f.value)}`).join("  ")} }`;
    this.lines.push(line);
  }

  /** Chooses and orders the fields to write: schema order with defaults elided, then the rest as written. */
  fieldsToPrint(c: ComponentNode): readonly ComponentFieldNode[] {
    const schema = this.registry?.get(c.type);
    if (schema === undefined) return c.fields;
    const used = new Set<number>();
    const out: ComponentFieldNode[] = [];
    for (const fs of schema.fields) {
      const idx = c.fields.findIndex((f) => f.key === fs.key);
      if (idx < 0) continue;
      used.add(idx);
      const f = c.fields[idx]!;
      // A field that carries comments is kept even when it equals the default, so no comment is lost.
      if (f.comments.length > 0 || !valuesEqual(f.value, fs.default)) out.push(f);
    }
    for (let i = 0; i < c.fields.length; i++) {
      if (!used.has(i)) out.push(c.fields[i]!);
    }
    return out;
  }

  timeline(t: TimelineNode): void {
    this.comments(t.comments, "");
    this.lines.push(`timeline ${t.name} ${formatNumber(t.frames)}f fps=${formatNumber(t.fps)}${t.loop ? " loop" : ""} {`);
    let width = 0;
    for (const tr of t.tracks) width = Math.max(width, tr.node.length + 1 + tr.prop.length);
    for (const tr of t.tracks) {
      this.comments(tr.comments, "  ");
      const label = `${tr.node}.${tr.prop}`;
      if (tr.keys.length === 0) this.lines.push(`  ${label}`);
      else {
        const keys = tr.keys.map((k) => `${formatNumber(k.frame)}:${printValue(k.value)}`).join("  ");
        this.lines.push(`  ${pad(label, width)}  ${keys}`);
      }
    }
    this.comments(t.trailingComments, "  ");
    this.lines.push("}");
  }

  machine(m: MachineNode): void {
    this.comments(m.comments, "");
    this.lines.push(`machine ${m.name} {`);
    for (const i of m.initials) {
      this.comments(i.comments, "  ");
      this.lines.push(`  initial ${i.name}`);
    }
    let sw = 0;
    for (const s of m.states) sw = Math.max(sw, s.name.length);
    for (const s of m.states) {
      this.comments(s.comments, "  ");
      if (s.trailingComments.length > 0) {
        this.lines.push(`  state ${pad(s.name, sw)} {`);
        for (const p of s.plays) this.lines.push(`    play ${p.name}`);
        if (s.goto) this.lines.push(`    goto ${s.goto.name}`);
        this.comments(s.trailingComments, "    ");
        this.lines.push("  }");
        continue;
      }
      const plays = [...s.plays.map((p) => `play ${p.name}`), ...(s.goto ? [`goto ${s.goto.name}`] : [])].join("  ");
      this.lines.push(`  state ${pad(s.name, sw)} { ${plays}${plays.length > 0 ? " " : ""}}`);
    }
    if (m.transitions.length > 0) {
      if (m.initials.length > 0 || m.states.length > 0) this.lines.push("");
      let fw = 0;
      let tw = 0;
      for (const t of m.transitions) {
        fw = Math.max(fw, t.from.length);
        tw = Math.max(tw, t.to.length);
      }
      for (const t of m.transitions) {
        this.comments(t.comments, "  ");
        this.lines.push(`  ${pad(t.from, fw)} -> ${pad(t.to, tw)} ${printTrigger(t.trigger)}`);
      }
    }
    this.comments(m.trailingComments, "  ");
    this.lines.push("}");
  }
}

/**
 * Prints a file as canonical `.grd` text. Idempotent: `print(parse(print(ast)).file)` equals `print(ast)`.
 *
 * With a `registry`, component fields equal to their schema default are omitted and the rest
 * are written in schema order.
 *
 * @example
 * const { file } = parse(source);
 * const text = print(file, registry);
 */
export function print(file: FileNode, registry?: SchemaRegistry): string {
  return new Printer(registry).file(file);
}
