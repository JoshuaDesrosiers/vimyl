/**
 * Semantic validation for `.grd` files.
 *
 * `validate(file, registry)` is a pure function: it takes a parsed AST and a component
 * schema registry (built-ins plus schemas extracted from user scripts) and returns
 * diagnostics. It never throws and never mutates the AST.
 */
import type {
  ArtboardNode,
  PhysicsNode,
  ComponentNode,
  Expr,
  FileNode,
  FontNode,
  MachineNode,
  NineSliceNode,
  NodeType,
  PaletteNode,
  PrefabNode,
  SceneNode,
  SpriteNode,
  TimelineNode,
  Value,
  ViewModelNode,
} from "./ast";
import { ANY_STATE, NODE_INPUTS } from "./ast";
import { diag, type Diagnostic, type Severity, type Span } from "./diagnostics";
import type { ComponentSchema, FieldSchema, SchemaRegistry } from "./schema";
import { normalizeScriptPath } from "./schema";
import { GRD_VERSION } from "./version";

type ExprType = "number" | "text" | "bool" | "error";

/** Palette membership test without per-char allocation. */
interface CharSet {
  ascii: Uint8Array;
  other: Set<number>;
}

function makeCharSet(): CharSet {
  return { ascii: new Uint8Array(128), other: new Set<number>() };
}
function addChar(set: CharSet, code: number): void {
  if (code < 128) set.ascii[code] = 1;
  else set.other.add(code);
}
function hasChar(set: CharSet, code: number): boolean {
  return code < 128 ? set.ascii[code] === 1 : set.other.has(code);
}

/** The font every text node draws with unless it names another. */
export const BUILTIN_FONT = "mite";
/** Largest glyph scale of a text node (`size=8`). */
export const MAX_TEXT_SIZE = 8;
const FORBIDDEN_PALETTE_CHARS = "{}#\"/";
const SNAKE = /^[a-z][a-z0-9_]*$/;
const PASCAL = /^[A-Z][A-Za-z0-9_]*$/;

/** The blend modes a node can draw with (`blend=` in `.grd`); `normal` is the default. */
export const BLEND_MODES: readonly string[] = ["normal", "add", "multiply", "screen"];

/** What kind of value a timeline key of an animatable property holds. */
export type PropKind = "number" | "visible" | "str" | "char" | "sprite" | "align";

const COMMON_PROPS: Readonly<Record<string, PropKind>> = { x: "number", y: "number", visible: "visible", opacity: "number" };
const NODE_PROPS: Readonly<Record<NodeType, Readonly<Record<string, PropKind>>>> = {
  camera: {},
  group: {},
  rect: { w: "number", h: "number", fill: "char" },
  sprite: { frame: "number", sprite: "sprite" },
  nineslice: { w: "number", h: "number", sprite: "sprite" },
  text: { text: "str", color: "char", align: "align" },
  progress: { value: "number", sprite: "sprite" },
};

/**
 * The properties a timeline track of a node of this type can animate, with the kind of value each key holds: `x`, `y` and
 * `visible` on every node, plus the ones of its form (`w`, `h`, `fill` on a rect, `frame` and `sprite` on a sprite, ...).
 * This is the table the validator checks tracks against, so an editor that offers these never writes an invalid track.
 *
 * @example
 * animatableProps("sprite"); // [{ prop: "x", kind: "number" }, ..., { prop: "frame", kind: "number" }, { prop: "sprite", kind: "sprite" }]
 */
export function animatableProps(nodeType: NodeType): { prop: string; kind: PropKind }[] {
  const out: { prop: string; kind: PropKind }[] = [];
  for (const [prop, kind] of Object.entries(COMMON_PROPS)) out.push({ prop, kind });
  for (const [prop, kind] of Object.entries(NODE_PROPS[nodeType])) out.push({ prop, kind });
  return out;
}

class Validator {
  diags: Diagnostic[] = [];

  palettes = new Map<string, PaletteNode>();
  paletteChars = new Map<string, CharSet>();
  allChars = makeCharSet();
  firstPalette: string | null = null;
  sprites = new Map<string, SpriteNode>();
  fonts = new Map<string, FontNode>();
  rules = new Map<string, NineSliceNode>();
  viewModels = new Map<string, ViewModelNode>();
  prefabs = new Map<string, PrefabNode>();
  timelines = new Map<string, TimelineNode>();
  scripts = new Set<string>();
  /** Node id -> node types it has anywhere in the file (for timeline property checks). */
  nodeTypes = new Map<string, Set<NodeType>>();
  /** Ids of the nodes of artboards (not of prefabs): what a machine condition can read id.hovered of. */
  artboardIds = new Set<string>();
  /** True while a machine when condition is checked: the only place a node input path is allowed. */
  inCondition = false;

  constructor(
    readonly file: FileNode,
    readonly registry: SchemaRegistry,
  ) {}

  add(severity: Severity, code: string, message: string, span: Span, hint?: string): void {
    this.diags.push(diag(severity, code, message, span, hint));
  }
  error(code: string, message: string, span: Span, hint?: string): void {
    this.add("error", code, message, span, hint);
  }
  warn(code: string, message: string, span: Span, hint?: string): void {
    this.add("warning", code, message, span, hint);
  }

  run(): Diagnostic[] {
    this.checkVersion();
    this.collect();
    for (const d of this.file.decls) {
      switch (d.kind) {
        case "palette":
          this.checkPalette(d);
          break;
        case "sprite":
          this.checkSprite(d);
          break;
        case "font":
          this.checkFont(d);
          break;
        case "nineslice":
          this.checkNineSlice(d);
          break;
        case "viewmodel":
          this.checkViewModel(d);
          break;
        case "script":
          break;
        case "artboard":
          this.checkArtboard(d);
          break;
        case "prefab":
          this.checkPrefab(d);
          break;
        case "timeline":
          this.checkTimeline(d);
          break;
        case "machine":
          this.checkMachine(d);
          break;
      }
    }
    this.diags.sort((a, b) => a.span.line - b.span.line || a.span.col - b.span.col);
    return this.diags;
  }

  // ------------------------------------------------------------ version and symbols

  checkVersion(): void {
    const v = this.file.version;
    if (v === null) return;
    if (v > GRD_VERSION) {
      this.error(
        "grd/version",
        `this file is format version ${v}, but this tool supports up to version ${GRD_VERSION}`,
        this.file.versionSpan,
        "update Griddle, or lower the version only if the file uses no newer features",
      );
    } else if (v < 1) {
      this.error(
        "grd/version",
        `format version ${v} is not valid; this tool supports versions 1 to ${GRD_VERSION}`,
        this.file.versionSpan,
        "write the header as `griddle 1`",
      );
    }
  }

  duplicate(kind: string, name: string, span: Span, first: Span): void {
    this.error(
      "grd/duplicate-name",
      `${kind} \`${name}\` is already declared on line ${first.line}`,
      span,
      `rename one of the ${kind}s`,
    );
  }

  collect(): void {
    for (const d of this.file.decls) {
      switch (d.kind) {
        case "palette": {
          const prev = this.palettes.get(d.name);
          if (prev) this.duplicate("palette", d.name, d.span, prev.span);
          else {
            this.palettes.set(d.name, d);
            const set = makeCharSet();
            for (const e of d.entries) {
              if (e.char.length === 1) {
                addChar(set, e.char.charCodeAt(0));
                addChar(this.allChars, e.char.charCodeAt(0));
              }
            }
            this.paletteChars.set(d.name, set);
            if (this.firstPalette === null) this.firstPalette = d.name;
          }
          break;
        }
        case "sprite": {
          const prev = this.sprites.get(d.name);
          if (prev) this.duplicate("sprite", d.name, d.span, prev.span);
          else this.sprites.set(d.name, d);
          break;
        }
        case "font": {
          const prev = this.fonts.get(d.name);
          if (prev) this.duplicate("font", d.name, d.span, prev.span);
          else this.fonts.set(d.name, d);
          break;
        }
        case "nineslice": {
          const prev = this.rules.get(d.sprite);
          if (prev) {
            this.error(
              "grd/nineslice-duplicate",
              `sprite \`${d.sprite}\` already has a nineslice rule on line ${prev.span.line}`,
              d.span,
              "keep one rule per sprite",
            );
          } else this.rules.set(d.sprite, d);
          break;
        }
        case "viewmodel": {
          const prev = this.viewModels.get(d.name);
          if (prev) this.duplicate("viewmodel", d.name, d.span, prev.span);
          else this.viewModels.set(d.name, d);
          break;
        }
        case "script": {
          const p = normalizeScriptPath(d.path);
          if (this.scripts.has(p)) {
            this.warn("grd/duplicate-script", `script "${d.path}" is imported twice`, d.span, "remove the repeated line");
          }
          this.scripts.add(p);
          break;
        }
        case "prefab": {
          const prev = this.prefabs.get(d.name);
          if (prev) this.duplicate("prefab", d.name, d.span, prev.span);
          else this.prefabs.set(d.name, d);
          this.collectNodes(d.children);
          break;
        }
        case "timeline": {
          const prev = this.timelines.get(d.name);
          if (prev) this.duplicate("timeline", d.name, d.span, prev.span);
          else this.timelines.set(d.name, d);
          break;
        }
        case "artboard":
          this.collectNodes(d.nodes);
          this.collectArtboardIds(d.nodes);
          break;
        case "machine":
          break;
      }
    }
    // artboard and machine duplicates are reported where they are checked
  }

  collectArtboardIds(nodes: readonly SceneNode[]): void {
    for (const n of nodes) {
      this.artboardIds.add(n.id);
      this.collectArtboardIds(n.children);
    }
  }

  collectNodes(nodes: readonly SceneNode[]): void {
    for (const n of nodes) {
      let set = this.nodeTypes.get(n.id);
      if (!set) {
        set = new Set<NodeType>();
        this.nodeTypes.set(n.id, set);
      }
      set.add(n.nodeType);
      this.collectNodes(n.children);
    }
  }

  naming(kind: string, name: string, span: Span, re: RegExp, style: string): void {
    if (name.length > 0 && !re.test(name)) {
      this.warn("grd/naming", `${kind} name \`${name}\` should be ${style}`, span, `rename it to follow the ${style} convention`);
    }
  }

  // ------------------------------------------------------------ palettes and sprites

  checkPalette(p: PaletteNode): void {
    this.naming("palette", p.name, p.span, SNAKE, "snake_case");
    const seen = new Map<string, Span>();
    for (const e of p.entries) {
      const forbidden =
        e.char.length !== 1 ||
        FORBIDDEN_PALETTE_CHARS.includes(e.char) ||
        /\s/.test(e.char);
      if (forbidden) {
        const why =
          e.char.length !== 1
            ? "palette chars must be a single UTF-16 character"
            : "the characters { } # \" / and whitespace cannot be palette chars";
        this.error("grd/palette-char-forbidden", `'${e.char}' cannot be used as a palette char`, e.span, why);
        continue;
      }
      const prev = seen.get(e.char);
      if (prev) {
        this.error(
          "grd/palette-char-duplicate",
          `palette char '${e.char}' is already defined on line ${prev.line}`,
          e.span,
          "use a different char or remove this line",
        );
      } else seen.set(e.char, e.span);
    }
  }

  checkSprite(s: SpriteNode): void {
    this.naming("sprite", s.name, s.span, SNAKE, "snake_case");
    if (!(Number.isInteger(s.width) && s.width >= 1) || !(Number.isInteger(s.height) && s.height >= 1)) {
      this.error(
        "grd/sprite-size",
        `sprite \`${s.name}\` has an invalid size ${s.width}x${s.height}`,
        s.span,
        "sizes are whole pixels of at least 1x1",
      );
    }
    if (s.fps !== null && !(s.fps > 0)) {
      this.error("grd/sprite-fps", `sprite \`${s.name}\` has fps=${s.fps}, which must be greater than 0`, s.span);
    }
    if (s.from !== null) return;

    let set: CharSet | null = null;
    let paletteName: string | null = null;
    if (s.palette !== null) {
      if (this.palettes.has(s.palette)) paletteName = s.palette;
      else {
        this.error(
          "grd/unknown-palette",
          `sprite \`${s.name}\` uses palette \`${s.palette}\`, which is not declared`,
          s.span,
          this.palettes.size > 0 ? `declared palettes: ${[...this.palettes.keys()].join(", ")}` : "declare it with `palette <name> { ... }`",
        );
      }
    } else paletteName = this.firstPalette;
    if (paletteName !== null) set = this.paletteChars.get(paletteName) ?? null;
    else if (s.palette === null) {
      this.error(
        "grd/no-palette",
        `sprite \`${s.name}\` has no palette to draw with`,
        s.span,
        "declare a palette before the sprite, or name one with `palette=<name>`",
      );
    }

    if (s.frames.length === 0) {
      this.error(
        "grd/sprite-no-frames",
        `sprite \`${s.name}\` has no rows`,
        s.span,
        `draw ${s.height} rows of ${s.width} chars between the braces, or load a file with \`from "..."\``,
      );
      return;
    }
    const reported = new Set<number>();
    for (let f = 0; f < s.frames.length; f++) {
      const frame = s.frames[f]!;
      if (frame.rows.length !== s.height) {
        const at = frame.rowSpans[0] ?? s.span;
        const diff = s.height - frame.rows.length;
        this.error(
          "grd/frame-rows",
          `frame ${f + 1} has ${frame.rows.length} rows, expected ${s.height}`,
          at,
          diff > 0 ? `add ${diff} more row${diff === 1 ? "" : "s"}` : `remove ${-diff} row${diff === -1 ? "" : "s"}`,
        );
      }
      for (let r = 0; r < frame.rows.length; r++) {
        const row = frame.rows[r]!;
        const span = frame.rowSpans[r]!;
        if (row.length !== s.width) {
          const diff = s.width - row.length;
          this.error(
            "grd/row-length",
            `row ${r + 1} is ${row.length} chars, expected ${s.width}`,
            span,
            diff > 0
              ? `add ${diff} more char${diff === 1 ? "" : "s"} (use the transparent palette char for empty pixels)`
              : `remove ${-diff} char${diff === -1 ? "" : "s"}`,
          );
        }
        if (set !== null) {
          for (let i = 0; i < row.length; i++) {
            const code = row.charCodeAt(i);
            if (!hasChar(set, code) && !reported.has(code)) {
              reported.add(code);
              this.error(
                "grd/char-not-in-palette",
                `char '${row.charAt(i)}' is not in palette \`${paletteName}\``,
                { line: span.line, col: span.col + i, len: 1 },
                `add \`${row.charAt(i)}  #rrggbb\` to the palette or use a char it defines`,
              );
            }
          }
        }
      }
    }
  }

  checkFont(f: FontNode): void {
    this.naming("font", f.name, f.span, SNAKE, "snake_case");
    if (f.name === BUILTIN_FONT) {
      this.error("grd/font-reserved", `\`${BUILTIN_FONT}\` is the built-in font and cannot be redeclared`, f.span, "choose another name");
    }
    if (!(Number.isInteger(f.width) && f.width >= 1) || !(Number.isInteger(f.height) && f.height >= 1)) {
      this.error("grd/font-size", `font \`${f.name}\` has an invalid glyph size ${f.width}x${f.height}`, f.span, "sizes are whole pixels of at least 1x1");
    }
    if (f.advance !== null && !(Number.isInteger(f.advance) && f.advance >= 1)) {
      this.error("grd/font-advance", `font \`${f.name}\` has advance=${f.advance}, which must be a whole number of at least 1`, f.span, `the default is ${f.width + 1} (the glyph width and a 1 px gap)`);
    }
    let set: CharSet | null = null;
    if (f.palette !== null) {
      if (this.palettes.has(f.palette)) set = this.paletteChars.get(f.palette) ?? null;
      else {
        this.error(
          "grd/unknown-palette",
          `font \`${f.name}\` uses palette \`${f.palette}\`, which is not declared`,
          f.span,
          this.palettes.size > 0 ? `declared palettes: ${[...this.palettes.keys()].join(", ")}` : "declare it with `palette <name> { ... }`",
        );
      }
    }
    if (f.glyphs.length === 0) {
      this.error("grd/font-no-glyphs", `font \`${f.name}\` has no glyphs`, f.span, `start each glyph with a \`--- "A"\` line followed by ${f.height} rows of ${f.width} chars`);
      return;
    }
    const seen = new Map<string, Span>();
    const reported = new Set<number>();
    for (const g of f.glyphs) {
      const code = g.char.length === 1 ? g.char.charCodeAt(0) : -1;
      if (code < 33 || code > 126) {
        this.error("grd/glyph-char", `\`${g.char}\` cannot be a glyph: use one visible ASCII character`, g.span, "a space needs no glyph (it draws nothing)");
      } else {
        const prev = seen.get(g.char);
        if (prev) this.error("grd/glyph-duplicate", `glyph "${g.char}" is already drawn on line ${prev.line}`, g.span, "remove one of them");
        else seen.set(g.char, g.span);
      }
      if (g.rows.length !== f.height) {
        const diff = f.height - g.rows.length;
        this.error(
          "grd/frame-rows",
          `glyph "${g.char}" has ${g.rows.length} rows, expected ${f.height}`,
          g.rowSpans[0] ?? g.span,
          diff > 0 ? `add ${diff} more row${diff === 1 ? "" : "s"}` : `remove ${-diff} row${diff === -1 ? "" : "s"}`,
        );
      }
      for (let r = 0; r < g.rows.length; r++) {
        const row = g.rows[r]!;
        const span = g.rowSpans[r]!;
        if (row.length !== f.width) {
          const diff = f.width - row.length;
          this.error(
            "grd/row-length",
            `row ${r + 1} of glyph "${g.char}" is ${row.length} chars, expected ${f.width}`,
            span,
            diff > 0 ? `add ${diff} more char${diff === 1 ? "" : "s"} (\`.\` is an empty pixel)` : `remove ${-diff} char${diff === -1 ? "" : "s"}`,
          );
        }
        if (set !== null) {
          for (let i = 0; i < row.length; i++) {
            const c = row.charCodeAt(i);
            if (!hasChar(set, c) && !reported.has(c)) {
              reported.add(c);
              this.error(
                "grd/char-not-in-palette",
                `char '${row.charAt(i)}' is not in palette \`${f.palette}\``,
                { line: span.line, col: span.col + i, len: 1 },
                `add \`${row.charAt(i)}  #rrggbb\` to the palette or use a char it defines`,
              );
            }
          }
        }
      }
    }
  }

  checkNineSlice(n: NineSliceNode): void {
    const sprite = this.sprites.get(n.sprite);
    if (!sprite) {
      this.error(
        "grd/nineslice-unknown-sprite",
        `nineslice refers to sprite \`${n.sprite}\`, which is not declared`,
        n.span,
        "declare the sprite first, or fix the name",
      );
    }
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const v = n[side];
      if (!Number.isInteger(v) || v < 0) {
        this.error("grd/nineslice-margins", `margin \`${side}\` is ${v}, expected a whole number of at least 0`, n.span);
      }
    }
    if (sprite) {
      if (n.left + n.right >= sprite.width) {
        this.error(
          "grd/nineslice-margins",
          `left + right is ${n.left + n.right}, which leaves no center in a sprite ${sprite.width}px wide`,
          n.span,
          `use margins that add up to less than ${sprite.width}`,
        );
      }
      if (n.top + n.bottom >= sprite.height) {
        this.error(
          "grd/nineslice-margins",
          `top + bottom is ${n.top + n.bottom}, which leaves no center in a sprite ${sprite.height}px tall`,
          n.span,
          `use margins that add up to less than ${sprite.height}`,
        );
      }
    }
  }

  // ------------------------------------------------------------ view models

  checkViewModel(vm: ViewModelNode): void {
    this.naming("viewmodel", vm.name, vm.span, PASCAL, "PascalCase");
    const seen = new Set<string>();
    for (const p of vm.props) {
      if (seen.has(p.name)) {
        this.error("grd/viewmodel-duplicate-prop", `property \`${p.name}\` is declared twice in \`${vm.name}\``, p.span);
      }
      seen.add(p.name);
      if (p.type === "trigger") {
        if (p.default !== null) {
          this.error("grd/viewmodel-trigger-default", `trigger \`${p.name}\` cannot have a default value`, p.span, "remove the `= ...` part");
        }
        if (p.range !== null) {
          this.error("grd/viewmodel-range", `trigger \`${p.name}\` cannot have a range`, p.span);
        }
        continue;
      }
      if (p.default !== null) {
        const want = p.type === "number" ? "num" : p.type === "text" ? "str" : "bool";
        if (p.default.t !== want) {
          this.error(
            "grd/viewmodel-default-type",
            `default of \`${p.name}\` is ${showValue(p.default)}, which is not a ${p.type}`,
            p.span,
            p.type === "text" ? 'write text in quotes, for example `= "BOO!"`' : p.type === "bool" ? "use true or false" : "use a number",
          );
        }
      }
      if (p.range !== null) {
        if (p.type !== "number") {
          this.error("grd/viewmodel-range", `\`range\` only applies to number properties, but \`${p.name}\` is ${p.type}`, p.span);
        } else {
          if (p.range.min > p.range.max) {
            this.error("grd/viewmodel-range", `range ${p.range.min}..${p.range.max} is empty`, p.span, "write the smaller number first");
          } else if (p.default !== null && p.default.t === "num" && (p.default.v < p.range.min || p.default.v > p.range.max)) {
            this.error(
              "grd/viewmodel-range",
              `default ${p.default.v} of \`${p.name}\` is outside range ${p.range.min}..${p.range.max}`,
              p.span,
            );
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ nodes and components

  checkArtboard(a: ArtboardNode): void {
    this.naming("artboard", a.name, a.span, PASCAL, "PascalCase");
    const seen = this.seenArtboards ?? (this.seenArtboards = new Map<string, Span>());
    const prev = seen.get(a.name);
    if (prev) this.duplicate("artboard", a.name, a.span, prev);
    else seen.set(a.name, a.span);
    if (!(Number.isInteger(a.width) && a.width >= 1) || !(Number.isInteger(a.height) && a.height >= 1)) {
      this.error("grd/bad-size-value", `artboard \`${a.name}\` has an invalid size ${a.width}x${a.height}`, a.span, "sizes are whole pixels of at least 1x1");
    }
    if (a.bg !== null) this.checkPaletteChar(a.bg, a.span, `artboard \`${a.name}\` bg`);
    if (a.physics !== null) this.checkPhysics(a.physics);
    const ids = new Map<string, Span>();
    this.collectIds(a.nodes, ids);
    this.checkNodes(a.nodes, ids);
  }
  seenArtboards: Map<string, Span> | null = null;

  /** Checks the `physics { }` settings of an artboard: value ranges and the layer list (at most 16 bits). */
  checkPhysics(p: PhysicsNode): void {
    if (p.scale !== null && !(p.scale > 0 && Number.isFinite(p.scale))) {
      this.error("grd/physics-value", `physics scale ${p.scale} must be greater than 0`, p.span, "scale is pixels per meter, for example `scale 16`");
    }
    if (p.rate !== null && !(Number.isInteger(p.rate) && p.rate >= 1 && p.rate <= 240)) {
      this.error("grd/physics-value", `physics rate ${p.rate} must be a whole number from 1 to 240`, p.span, "rate is steps per second, for example `rate 60`");
    }
    if (p.gravity !== null && !(Number.isFinite(p.gravity.x) && Number.isFinite(p.gravity.y))) {
      this.error("grd/physics-value", "physics gravity must be finite numbers", p.span);
    }
    if (p.layers === null) return;
    const seen = new Set<string>();
    for (const name of p.layers) {
      if (seen.has(name)) this.error("grd/layer-duplicate", `layer \`${name}\` is listed twice`, p.span, "layer names are unique");
      seen.add(name);
      this.naming("layer", name, p.span, SNAKE, "snake_case");
    }
    // The layer `default` always exists; it is added in front when the list omits it.
    const total = seen.size + (seen.has("default") ? 0 : 1);
    if (total > 16) {
      this.error("grd/layer-count", `${total} layers are declared, the most is 16 (one bit each, \`default\` included)`, p.span, "remove layers you do not use");
    }
  }

  /** Collects all node ids of a tree and reports repeats (R7.4). */
  collectIds(nodes: readonly SceneNode[], ids: Map<string, Span>): void {
    for (const n of nodes) {
      const prev = ids.get(n.id);
      if (prev) {
        this.error(
          "grd/duplicate-node-id",
          `node id \`${n.id}\` is already used on line ${prev.line}`,
          n.span,
          "node ids must be unique within an artboard",
        );
      } else ids.set(n.id, n.span);
      this.collectIds(n.children, ids);
    }
  }

  checkPrefab(p: PrefabNode): void {
    this.naming("prefab", p.name, p.span, PASCAL, "PascalCase");
    if (p.sprite.length > 0 && !this.sprites.has(p.sprite)) {
      this.error("grd/unknown-sprite", `prefab \`${p.name}\` uses sprite \`${p.sprite}\`, which is not declared`, p.span);
    }
    const ids = new Map<string, Span>();
    this.collectIds(p.children, ids);
    for (const c of p.components) this.checkComponent(c, ids);
    this.checkNodes(p.children, ids);
  }

  checkNodes(nodes: readonly SceneNode[], ids: ReadonlyMap<string, Span>): void {
    for (const n of nodes) {
      this.checkNode(n, ids);
      this.checkNodes(n.children, ids);
    }
  }

  checkNode(n: SceneNode, ids: ReadonlyMap<string, Span>): void {
    this.naming("node", n.id, n.span, SNAKE, "snake_case");
    const props = n.props;
    for (const key of ["at", "size", "pad"] as const) {
      const v = props[key];
      if (v !== undefined && v.t === "vec") {
        if (!Number.isInteger(v.x) || !Number.isInteger(v.y)) {
          this.error("grd/whole-pixels", `\`${key}\` of \`${n.id}\` is ${v.x},${v.y}; every pixel is a whole pixel`, n.span, "use whole numbers");
        }
      }
    }
    if (props.clip !== undefined && n.nodeType !== "rect" && n.nodeType !== "nineslice") {
      this.error("grd/clip-not-allowed", `\`${n.id}\` is a ${n.nodeType}; only rects and nine-slices (which have a box) can clip their children`, n.span, "put the children in a rect or nine-slice with `clip`");
    }
    const fr = props.frame;
    if (fr !== undefined && fr.t === "num") {
      const ref = n.nodeType === "sprite" || n.nodeType === "nineslice" ? (props.sprite?.t === "ident" ? props.sprite.v : n.id) : null;
      const count = ref === null ? 0 : (this.sprites.get(ref)?.frames.length ?? 0);
      if (ref === null) this.error("grd/frame-not-allowed", `\`${n.id}\` is a ${n.nodeType}; only sprites and nine-slices have a frame`, n.span, "remove `frame=`");
      else if (!Number.isInteger(fr.v) || fr.v < 0 || (count > 0 && fr.v >= count)) {
        this.error("grd/frame-range", `frame of \`${n.id}\` is ${fr.v}; sprite \`${ref}\` has frames 0 to ${Math.max(0, count - 1)}`, n.span, "use a whole frame number in that range");
      }
    }
    const op = props.opacity;
    if (op !== undefined && op.t === "num" && !(op.v >= 0 && op.v <= 1)) {
      this.error("grd/opacity-range", `opacity of \`${n.id}\` is ${op.v}; it goes from 0 (invisible) to 1 (opaque)`, n.span, "use a number from 0 to 1");
    }
    const bl = props.blend;
    if (bl !== undefined && bl.t === "ident" && !BLEND_MODES.includes(bl.v)) {
      this.error("grd/unknown-blend", `blend of \`${n.id}\` is \`${bl.v}\`; it is one of ${BLEND_MODES.join(", ")}`, n.span, nearby(bl.v, BLEND_MODES, "blend modes"));
    }
    switch (n.nodeType) {
      case "rect": {
        const f = props.fill;
        if (f !== undefined && f.t === "ident") this.checkPaletteChar(f.v, n.span, `fill of \`${n.id}\``);
        break;
      }
      case "sprite": {
        // `sprite id: name at ...` names the sprite; the shorthand `sprite id at ...` uses the id.
        const ref = props.sprite !== undefined && props.sprite.t === "ident" ? props.sprite.v : n.id;
        if (!this.sprites.has(ref)) {
          const shorthand = ref === n.id;
          this.error(
            "grd/unknown-sprite",
            shorthand
              ? `sprite node \`${n.id}\` draws sprite \`${ref}\` (the id is the sprite name), and no such sprite is declared`
              : `sprite node \`${n.id}\` uses sprite \`${ref}\`, which is not declared`,
            n.span,
            this.sprites.size > 0
              ? nearby(ref, this.sprites.keys(), "sprites") + (shorthand ? `; to draw another sprite write \`sprite ${n.id}: <sprite> at X,Y\`` : "")
              : "declare the sprite first",
          );
        }
        break;
      }
      case "nineslice": {
        const s = props.sprite;
        if (s !== undefined && s.t === "ident") {
          if (!this.sprites.has(s.v)) {
            this.error("grd/unknown-sprite", `nineslice \`${n.id}\` uses sprite \`${s.v}\`, which is not declared`, n.span);
          } else {
            const rule = this.rules.get(s.v);
            if (!rule) {
              this.error(
                "grd/nineslice-missing-rule",
                `sprite \`${s.v}\` has no nineslice rule`,
                n.span,
                `add \`nineslice ${s.v} { top 2 right 2 bottom 2 left 2 fill stretch }\``,
              );
            } else {
              const size = props.size;
              if (size !== undefined && size.t === "vec" && (size.x < rule.left + rule.right || size.y < rule.top + rule.bottom)) {
                this.warn(
                  "grd/nineslice-too-small",
                  `\`${n.id}\` is ${size.x}x${size.y}, smaller than the margins of \`${s.v}\` (${rule.left + rule.right}x${rule.top + rule.bottom})`,
                  n.span,
                  "corners are never scaled, so they will overlap",
                );
              }
            }
          }
        }
        break;
      }
      case "text": {
        const c = props.color;
        if (c !== undefined && c.t === "ident") this.checkPaletteChar(c.v, n.span, `color of \`${n.id}\``);
        const a = props.align;
        if (a !== undefined && a.t === "ident" && a.v !== "left" && a.v !== "center" && a.v !== "right") {
          this.error("grd/bad-align", `align \`${a.v}\` is not valid`, n.span, "use left, center or right");
        }
        const font = props.font;
        if (font !== undefined && font.t === "ident" && font.v !== BUILTIN_FONT && !this.fonts.has(font.v)) {
          this.error(
            "grd/unknown-font",
            `text \`${n.id}\` uses font \`${font.v}\`, which is not declared`,
            n.span,
            `use \`${BUILTIN_FONT}\`${this.fonts.size > 0 ? `, ${[...this.fonts.keys()].join(", ")}` : ""}, or declare it with \`font ${font.v} 5x7 { ... }\``,
          );
        }
        const size = props.size;
        if (size !== undefined && size.t === "num" && !(Number.isInteger(size.v) && size.v >= 1 && size.v <= MAX_TEXT_SIZE)) {
          this.error("grd/text-size", `size=${size.v} is not a valid text size`, n.span, `text scales by whole numbers from 1 to ${MAX_TEXT_SIZE}, so it stays crisp`);
        }
        if (n.bind !== null) this.typeOf(n.bind);
        break;
      }
      case "progress": {
        const s = props.sprite;
        if (s !== undefined && s.t === "ident" && !this.sprites.has(s.v)) {
          this.error("grd/unknown-sprite", `progress \`${n.id}\` uses sprite \`${s.v}\`, which is not declared`, n.span);
        }
        if (n.bind !== null) {
          const t = this.typeOf(n.bind);
          if (t !== "error" && t !== "number") {
            this.error("grd/bind-type", `progress \`${n.id}\` needs a number to bind, found ${t}`, n.bind.span, "bind a number such as `Player.hp / 100`");
          }
        }
        break;
      }
      case "camera":
      case "group":
        break;
    }
    for (const c of n.components) this.checkComponent(c, ids);
  }

  checkPaletteChar(ch: string, span: Span, what: string): void {
    if (ch.length === 1 && hasChar(this.allChars, ch.charCodeAt(0))) return;
    this.error(
      "grd/unknown-char",
      `${what} uses '${ch}', which no palette defines`,
      span,
      this.palettes.size === 0 ? "declare a palette first" : "use a char from your palette",
    );
  }

  checkComponent(c: ComponentNode, ids: ReadonlyMap<string, Span>): void {
    const schema = this.registry.get(c.type);
    if (!schema) {
      this.warn(
        "grd/unknown-component",
        `unknown component \`${c.type}\``,
        c.span,
        `import the script that exports it with \`script "./scripts/${c.type}.ts"\`; the block is kept as written`,
      );
      return;
    }
    if (schema.source !== "builtin" && !this.scripts.has(normalizeScriptPath(schema.source.script))) {
      this.warn(
        "grd/script-not-imported",
        `component \`${c.type}\` comes from "${schema.source.script}", which this file does not import`,
        c.span,
        `add \`script "${schema.source.script}"\``,
      );
    }
    const byKey = new Map<string, FieldSchema>();
    for (const f of schema.fields) byKey.set(f.key, f);
    const seen = new Set<string>();
    for (const f of c.fields) {
      const fs = byKey.get(f.key);
      if (!fs) {
        this.warn(
          "grd/unknown-field",
          `\`${c.type}\` has no field \`${f.key}\``,
          f.span,
          `known fields: ${schema.fields.map((x) => x.key).join(", ") || "(none)"}; the field is kept as written`,
        );
        continue;
      }
      if (seen.has(f.key)) {
        this.error("grd/duplicate-field", `field \`${f.key}\` is set twice in \`${c.type}\``, f.span, "remove one of them");
        continue;
      }
      seen.add(f.key);
      this.checkField(schema, fs, f.value, f.valueSpan, ids);
    }
  }

  checkField(schema: ComponentSchema, fs: FieldSchema, v: Value, span: Span, ids: ReadonlyMap<string, Span>): void {
    const where = `\`${schema.type}.${fs.key}\``;
    this.checkValueOfType(where, fs, fs.type, v, span, ids);
  }

  checkValueOfType(where: string, fs: FieldSchema, type: FieldSchema["type"], v: Value, span: Span, ids: ReadonlyMap<string, Span>): void {
    const mismatch = (expect: string): void => {
      this.error("grd/field-type", `${where} expects ${expect}, found ${showValue(v)}`, span, hintFor(type, fs));
    };
    switch (type) {
      case "number":
      case "int": {
        if (v.t !== "num" || !Number.isFinite(v.v)) return mismatch(type === "int" ? "a whole number" : "a number");
        if (type === "int" && !Number.isInteger(v.v)) return mismatch("a whole number");
        this.checkRange(where, fs, v.v, span);
        return;
      }
      case "bool":
        if (v.t !== "bool") mismatch("true or false");
        return;
      case "text":
      case "asset":
        if (v.t !== "str") mismatch(type === "asset" ? 'a quoted file path like "./art/x.png"' : "a quoted string");
        return;
      case "enum": {
        if (v.t !== "ident") return mismatch(fs.options ? `one of ${fs.options.join(", ")}` : "a name");
        if (fs.options && !fs.options.includes(v.v)) {
          this.error("grd/field-type", `${where} must be one of ${fs.options.join(", ")}, found \`${v.v}\``, span, `use one of: ${fs.options.join(", ")}`);
        }
        return;
      }
      case "color": {
        const ch = v.t === "ident" ? v.v : v.t === "num" && Number.isInteger(v.v) && v.v >= 0 && v.v <= 9 ? String(v.v) : null;
        if (ch === null || ch.length !== 1) return mismatch("a palette char");
        this.checkPaletteChar(ch, span, where);
        return;
      }
      case "node":
        if (v.t !== "ident") return mismatch("a node id");
        if (!ids.has(v.v)) {
          this.error("grd/field-reference", `${where} refers to node \`${v.v}\`, which does not exist here`, span, nearby(v.v, ids.keys(), "nodes here"));
        }
        return;
      case "prefab":
        if (v.t !== "ident") return mismatch("a prefab name");
        if (!this.prefabs.has(v.v)) {
          this.error("grd/field-reference", `${where} refers to prefab \`${v.v}\`, which is not declared`, span, nearby(v.v, this.prefabs.keys(), "prefabs"));
        }
        return;
      case "data":
        if (v.t !== "ident") return mismatch("a view model name");
        if (!this.viewModels.has(v.v)) {
          this.error("grd/field-reference", `${where} refers to view model \`${v.v}\`, which is not declared`, span, nearby(v.v, this.viewModels.keys(), "view models"));
        }
        return;
      case "vec2":
        if (v.t !== "vec") mismatch("a vector like 4,8");
        return;
      case "list": {
        if (v.t !== "list") return mismatch("a list like [1, 2]");
        if (fs.of !== undefined) {
          for (const item of v.items) this.checkValueOfType(`${where} item`, fs, fs.of, item, span, ids);
        }
        return;
      }
    }
  }

  checkRange(where: string, fs: FieldSchema, n: number, span: Span): void {
    if (fs.min !== undefined && n < fs.min) {
      this.error("grd/field-range", `${where} is ${n}, below the minimum ${fs.min}`, span, rangeHint(fs));
    } else if (fs.max !== undefined && n > fs.max) {
      this.error("grd/field-range", `${where} is ${n}, above the maximum ${fs.max}`, span, rangeHint(fs));
    }
  }

  // ------------------------------------------------------------ timelines

  checkTimeline(t: TimelineNode): void {
    this.naming("timeline", t.name, t.span, SNAKE, "snake_case");
    if (!Number.isInteger(t.frames) || t.frames < 1) {
      this.error("grd/timeline-length", `timeline \`${t.name}\` has length ${t.frames}f, expected a whole number of frames of at least 1`, t.span);
    }
    if (!Number.isInteger(t.fps) || t.fps < 1) {
      this.error("grd/timeline-length", `timeline \`${t.name}\` has fps=${t.fps}, expected a whole number of at least 1`, t.span);
    }
    for (const track of t.tracks) {
      const types = this.nodeTypes.get(track.node);
      let kind: PropKind | null = null;
      if (!types) {
        this.error(
          "grd/timeline-unknown-node",
          `track refers to node \`${track.node}\`, which no artboard or prefab declares`,
          track.span,
          nearby(track.node, this.nodeTypes.keys(), "nodes"),
        );
      } else {
        const common = COMMON_PROPS[track.prop];
        if (common !== undefined) kind = common;
        else {
          for (const nt of types) {
            const k = NODE_PROPS[nt][track.prop];
            if (k !== undefined) {
              kind = k;
              break;
            }
          }
        }
        if (kind === null) {
          const known = new Set<string>(Object.keys(COMMON_PROPS));
          for (const nt of types) for (const k of Object.keys(NODE_PROPS[nt])) known.add(k);
          this.error(
            "grd/timeline-unknown-prop",
            `\`${track.node}\` has no animatable property \`${track.prop}\``,
            track.span,
            `animatable properties: ${[...known].join(", ")}`,
          );
        }
      }
      let prev = -1;
      for (const key of track.keys) {
        if (!Number.isInteger(key.frame) || key.frame < 0 || (Number.isInteger(t.frames) && key.frame >= t.frames)) {
          this.error(
            "grd/timeline-key-range",
            `key frame ${key.frame} is outside timeline \`${t.name}\` (frames 0 to ${t.frames - 1})`,
            key.span,
            `use a whole frame number below ${t.frames}, or lengthen the timeline`,
          );
        } else if (key.frame <= prev) {
          this.error(
            "grd/timeline-key-order",
            `key frame ${key.frame} must come after frame ${prev} in \`${track.node}.${track.prop}\``,
            key.span,
            "list keys in increasing frame order, one per frame",
          );
        }
        if (Number.isInteger(key.frame)) prev = Math.max(prev, key.frame);
        if (kind !== null) this.checkKeyValue(track.node, track.prop, kind, key.value, key.span);
      }
    }
  }

  checkKeyValue(node: string, prop: string, kind: PropKind, v: Value, span: Span): void {
    const where = `\`${node}.${prop}\``;
    const bad = (expect: string): void => {
      this.error("grd/timeline-value-type", `${where} expects ${expect}, found ${showValue(v)}`, span);
    };
    switch (kind) {
      case "number":
        if (v.t !== "num") bad("a number");
        return;
      case "visible":
        if (v.t !== "num" && v.t !== "bool") bad("1/0 or true/false");
        return;
      case "str":
        if (v.t !== "str") bad("a quoted string");
        return;
      case "char": {
        const ch = v.t === "ident" ? v.v : v.t === "num" && Number.isInteger(v.v) && v.v >= 0 && v.v <= 9 ? String(v.v) : null;
        if (ch === null || ch.length !== 1) return bad("a palette char");
        this.checkPaletteChar(ch, span, where);
        return;
      }
      case "sprite":
        if (v.t !== "ident") return bad("a sprite name");
        if (!this.sprites.has(v.v)) {
          this.error("grd/unknown-sprite", `${where} refers to sprite \`${v.v}\`, which is not declared`, span, nearby(v.v, this.sprites.keys(), "sprites"));
        }
        return;
      case "align":
        if (v.t !== "ident" || (v.v !== "left" && v.v !== "center" && v.v !== "right")) bad("left, center or right");
        return;
    }
  }

  // ------------------------------------------------------------ machines

  checkMachine(m: MachineNode): void {
    this.naming("machine", m.name, m.span, PASCAL, "PascalCase");
    const seenMachines = this.seenMachines ?? (this.seenMachines = new Map<string, Span>());
    const prevMachine = seenMachines.get(m.name);
    if (prevMachine) this.duplicate("machine", m.name, m.span, prevMachine);
    else seenMachines.set(m.name, m.span);

    const states = new Map<string, Span>();
    for (const s of m.states) {
      const prev = states.get(s.name);
      if (prev) {
        this.error("grd/machine-duplicate-state", `state \`${s.name}\` is declared twice in \`${m.name}\``, s.span, `first declared on line ${prev.line}`);
      } else states.set(s.name, s.span);
      if (s.goto) {
        const names = this.file.decls.flatMap((d) => (d.kind === "artboard" ? [d.name] : []));
        if (!names.includes(s.goto.name)) this.error("grd/unknown-artboard", `state \`${s.name}\` goes to artboard \`${s.goto.name}\`, which is not declared`, s.goto.span, nearby(s.goto.name, names, "artboards"));
      }
      for (const p of s.plays) {
        if (!this.timelines.has(p.name)) {
          this.error("grd/machine-unknown-timeline", `state \`${s.name}\` plays timeline \`${p.name}\`, which is not declared`, p.span, nearby(p.name, this.timelines.keys(), "timelines"));
        }
      }
    }
    if (m.initials.length === 0) {
      this.error("grd/machine-initial", `machine \`${m.name}\` has no \`initial\` state`, m.span, "add `initial <state>` as the first line");
    } else {
      for (let i = 1; i < m.initials.length; i++) {
        this.error("grd/machine-initial", `machine \`${m.name}\` has more than one \`initial\` state`, m.initials[i]!.span, "keep exactly one `initial` line");
      }
    }
    for (const init of m.initials) {
      if (!states.has(init.name)) {
        this.error("grd/machine-unknown-state", `initial state \`${init.name}\` is not declared`, init.span, nearby(init.name, states.keys(), "states"));
      }
    }
    const edges = new Map<string, string[]>();
    const anyTargets: string[] = [];
    for (const t of m.transitions) {
      if (t.from !== ANY_STATE && !states.has(t.from)) {
        this.error("grd/machine-unknown-state", `transition starts at state \`${t.from}\`, which is not declared`, t.span, nearby(t.from, states.keys(), "states"));
      }
      if (!states.has(t.to)) {
        this.error("grd/machine-unknown-state", `transition goes to state \`${t.to}\`, which is not declared`, t.toSpan, nearby(t.to, states.keys(), "states"));
      }
      if (t.from === ANY_STATE) anyTargets.push(t.to);
      else {
        const list = edges.get(t.from);
        if (list) list.push(t.to);
        else edges.set(t.from, [t.to]);
      }
      const trig = t.trigger;
      switch (trig.kind) {
        case "when": {
          this.inCondition = true;
          const type = this.typeOf(trig.expr);
          this.inCondition = false;
          if (type !== "error" && type !== "bool") {
            this.error("grd/expr-type", `\`when\` needs a true/false condition, found ${type}`, trig.expr.span, "compare it, for example `Player.hp < 25`");
          }
          break;
        }
        case "on": {
          const p = trig.path;
          const vm = p.segments.length === 2 ? this.viewModels.get(p.segments[0]!) : undefined;
          const prop = vm?.props.find((x) => x.name === p.segments[1]);
          if (!prop || prop.type !== "trigger") {
            this.error(
              "grd/machine-unknown-trigger",
              `\`${p.segments.join(".")}\` is not a trigger`,
              p.span,
              "declare `name: trigger` in a viewmodel and use it as `on Model.name`",
            );
          }
          break;
        }
        case "afterMs":
          break;
        case "afterEnd":
          break;
      }
    }
    // Reachability
    const initial = m.initials[0];
    if (initial !== undefined && states.has(initial.name)) {
      const reached = new Set<string>([initial.name]);
      const queue = [initial.name];
      for (const t of anyTargets) {
        if (states.has(t) && !reached.has(t)) {
          reached.add(t);
          queue.push(t);
        }
      }
      while (queue.length > 0) {
        const cur = queue.pop()!;
        for (const next of edges.get(cur) ?? []) {
          if (states.has(next) && !reached.has(next)) {
            reached.add(next);
            queue.push(next);
          }
        }
      }
      for (const s of m.states) {
        if (!reached.has(s.name)) {
          this.warn("grd/machine-unreachable", `state \`${s.name}\` can never be reached`, s.span, "add a transition into it, or remove it");
        }
      }
    }
  }
  seenMachines: Map<string, Span> | null = null;

  // ------------------------------------------------------------ expressions

  /** Type-checks an expression, reporting problems, and returns its type (or `error`). */
  typeOf(e: Expr): ExprType {
    switch (e.kind) {
      case "num":
        return "number";
      case "bool":
        return "bool";
      case "str":
        return "text";
      case "path":
        return this.pathType(e.segments, e.span, this.inCondition);
      case "template": {
        for (const part of e.parts) {
          if (part.kind === "path") this.pathType(part.path.segments, e.span);
        }
        return "text";
      }
      case "unary": {
        const t = this.typeOf(e.operand);
        if (t === "error") return "error";
        if (e.op === "not") {
          if (t !== "bool") return this.badOperand(`\`not\` needs a true/false value, found ${t}`, e.span);
          return "bool";
        }
        if (t !== "number") return this.badOperand(`unary \`-\` needs a number, found ${t}`, e.span);
        return "number";
      }
      case "binary": {
        const l = this.typeOf(e.left);
        const r = this.typeOf(e.right);
        if (l === "error" || r === "error") {
          return e.op === "and" || e.op === "or" || isComparison(e.op) ? "bool" : l === "error" ? r : l;
        }
        switch (e.op) {
          case "and":
          case "or":
            if (l !== "bool" || r !== "bool") return this.badOperand(`\`${e.op}\` needs true/false values, found ${l} and ${r}`, e.span);
            return "bool";
          case "==":
          case "!=":
            if (l !== r) return this.badOperand(`cannot compare ${l} with ${r} using \`${e.op}\``, e.span);
            return "bool";
          case "<":
          case "<=":
          case ">":
          case ">=":
            if (l !== "number" || r !== "number") return this.badOperand(`\`${e.op}\` needs numbers, found ${l} and ${r}`, e.span);
            return "bool";
          case "+":
            if (l === "text" && r === "text") return "text";
            if (l === "number" && r === "number") return "number";
            return this.badOperand(`cannot add ${l} and ${r}`, e.span);
          default:
            if (l !== "number" || r !== "number") return this.badOperand(`\`${e.op}\` needs numbers, found ${l} and ${r}`, e.span);
            return "number";
        }
      }
    }
  }

  badOperand(message: string, span: Span): ExprType {
    this.error("grd/expr-type", message, span);
    return "error";
  }

  pathType(segments: readonly string[], span: Span, inCondition = false): ExprType {
    const input = this.nodeInputPath(segments);
    if (input !== null && (inCondition || this.artboardIds.has(input.node))) {
      if (!inCondition) {
        this.error(
          "grd/expr-input-context",
          `\`${segments.join(".")}\` reads the pointer state of a node, which only a machine \`when\` condition can do`,
          span,
          "bindings recompute when a view model property changes; copy the state into a property from a script, or use it in `idle -> glow when " + segments.join(".") + "`",
        );
        return "error";
      }
      if (!this.artboardIds.has(input.node)) {
        this.error("grd/expr-unknown-node", `node \`${input.node}\` is not in any artboard, so it has no \`${input.name}\` state`, span, nearby(input.node, this.artboardIds, "nodes"));
        return "error";
      }
      return "bool";
    }
    if (segments.length !== 2) {
      this.error("grd/expr-unknown-path", `\`${segments.join(".")}\` is not a Model.prop path`, span, "write it as `ViewModel.property`");
      return "error";
    }
    const vm = this.viewModels.get(segments[0]!);
    if (!vm) {
      this.error("grd/expr-unknown-path", `view model \`${segments[0]}\` is not declared`, span, nearby(segments[0]!, this.viewModels.keys(), "view models"));
      return "error";
    }
    const prop = vm.props.find((p) => p.name === segments[1]);
    if (!prop) {
      this.error(
        "grd/expr-unknown-path",
        `view model \`${vm.name}\` has no property \`${segments[1]}\``,
        span,
        `properties: ${vm.props.map((p) => p.name).join(", ") || "(none)"}`,
      );
      return "error";
    }
    if (prop.type === "trigger") {
      this.error(
        "grd/expr-trigger",
        `trigger \`${vm.name}.${prop.name}\` cannot be used in an expression`,
        span,
        `use it as \`on ${vm.name}.${prop.name}\` in a machine transition`,
      );
      return "error";
    }
    return prop.type;
  }

  /** `node.hovered` and friends: a two-segment path whose second segment is a node input and whose first is no declared view model. */
  nodeInputPath(segments: readonly string[]): { node: string; name: string } | null {
    if (segments.length !== 2) return null;
    const name = segments[1]!;
    if (!(NODE_INPUTS as readonly string[]).includes(name) || this.viewModels.has(segments[0]!)) return null;
    return { node: segments[0]!, name };
  }
}

function isComparison(op: string): boolean {
  return op === "==" || op === "!=" || op === "<" || op === "<=" || op === ">" || op === ">=";
}

function showValue(v: Value): string {
  switch (v.t) {
    case "num":
      return String(v.v);
    case "bool":
      return String(v.v);
    case "ident":
      return `\`${v.v}\``;
    case "str":
      return JSON.stringify(v.v);
    case "vec":
      return `${v.x},${v.y}`;
    case "list":
      return `[${v.items.map(showValue).join(", ")}]`;
  }
}

function rangeHint(fs: FieldSchema): string {
  if (fs.min !== undefined && fs.max !== undefined) return `use a value from ${fs.min} to ${fs.max}`;
  if (fs.min !== undefined) return `use ${fs.min} or more`;
  return `use ${fs.max} or less`;
}

function hintFor(type: FieldSchema["type"], fs: FieldSchema): string {
  switch (type) {
    case "number":
      return "write a number, for example 48 or 0.5";
    case "int":
      return "write a whole number, for example 8";
    case "bool":
      return "write true or false";
    case "text":
      return 'write text in quotes, for example "hello"';
    case "enum":
      return fs.options ? `use one of: ${fs.options.join(", ")}` : "write a name";
    case "color":
      return "write one palette char, for example r";
    case "vec2":
      return "write x,y with no spaces, for example 4,8";
    case "list":
      return "write a list like [1, 2]";
    default:
      return "check the value type in the component's @field declaration";
  }
}

/** Builds a "did you mean" hint from a set of known names. */
function nearby(name: string, known: Iterable<string>, what: string): string {
  const list: string[] = [];
  let best: string | null = null;
  let bestDist = 3;
  for (const k of known) {
    list.push(k);
    const d = editDistance(name, k);
    if (d < bestDist) {
      bestDist = d;
      best = k;
    }
  }
  if (best !== null) return `did you mean \`${best}\`?`;
  return list.length > 0 ? `known ${what}: ${list.slice(0, 8).join(", ")}` : `no ${what} are declared`;
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  let prev = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Validates a parsed file against a component schema registry. Returns diagnostics sorted by
 * position; an empty list means the file is valid. Never throws.
 *
 * @example
 * const { file } = parse(source);
 * const diagnostics = validate(file, createRegistry(BUILTIN_SCHEMAS, scriptSchemas));
 */
export function validate(file: FileNode, registry: SchemaRegistry = new Map<string, ComponentSchema>()): Diagnostic[] {
  return new Validator(file, registry).run();
}
