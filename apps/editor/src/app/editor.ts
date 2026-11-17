/**
 * The editor: one object that owns the session (project, files), the layout, and the app-wide actions. Panels read its
 * signals and call its methods; nothing else holds state that two panels share.
 */
import { computed, effect, signal, type ReadonlySignal } from "@preact/signals-react";
import { Layout, type KeyValueStore, type Mode } from "../layout/layout";
import type { Diagnostic } from "@griddle/lang";
import { inlineImporter, type ImportRunner } from "../import/import-client";
import type { ImportOptions } from "../import/types";
import type { Doc } from "../model/doc";
import type { Project } from "../model/project";
import type { Session } from "../io/session";
import type { ComponentClip } from "../inspector/multi";
import { TOOL_LABELS, type PaintTool } from "../paint/tools";
import { paintPaletteOf } from "../paint/palette-of";
import { PaintState } from "../paint/paint-state";
import type { StageController } from "../stage/stage-controller";
import { PlaySession } from "../play/session";
import { newScriptComponent } from "./actions";
import { LiveData } from "./live-data";
import { AnimateState } from "../animate/state";
import { SpaceGesture } from "./space";
import { announce } from "../theme/announce";
import type { CommandId } from "./shortcuts";

/** A request for one line of text, shown as a dialog. */
export interface PromptSpec {
  title: string;
  label: string;
  initial?: string;
  confirm?: string;
  validate?(value: string): string | null;
  onSubmit(value: string): void;
}

/** A yes/no question, shown as a dialog. */
export interface ConfirmSpec {
  title: string;
  message: string;
  confirm: string;
  onConfirm(): void;
}

/** What the runtime reports while the stage or the play frame runs. */
export interface RuntimeStats {
  /** CPU milliseconds of the last frame. */
  ms: number;
  /** Entities (nodes) in the running scene. */
  entities: number;
  /** `webgl2`, `canvas2d` or `none`. */
  backend: string;
  /** Integer upscale of the stage, in device pixels. */
  scale: number;
  /** Machine states, e.g. `Hud_Logic: idle`. */
  state: string;
}

/** The tools of the toolbar: the select tool (nodes) and the paint tools (pixels). */
export type Tool = "select" | PaintTool;

/** The paint tool each tool command chooses. */
const TOOL_OF_COMMAND = { toolPencil: "pencil", toolEraser: "eraser", toolFill: "fill", toolPicker: "picker", toolLine: "line", toolRect: "rect", toolMarquee: "marquee" } as const satisfies Record<string, PaintTool>;

/**
 * The editor application state.
 *
 * @example
 * const editor = new Editor(session, safeStore());
 * editor.run("save");
 */
export class Editor {
  readonly layout: Layout;
  /** Play in the editor: the sandboxed frame, live edits, and restoring the scene on Stop. */
  readonly play: PlaySession;
  readonly project: ReadonlySignal<Project>;
  readonly doc: ReadonlySignal<Doc | null>;
  readonly tool = signal<Tool>("select");
  /** Color, mirror, frame, cursor and selection of the paint tools. */
  readonly paint = new PaintState();
  /** The stage controller, once the stage is on screen. */
  readonly stage = signal<StageController | null>(null);
  /** The Space key: pan with a drag, play with a tap. */
  readonly space = new SpaceGesture();
  /** The dialog being shown, if any. */
  readonly prompt = signal<PromptSpec | null>(null);
  /** The artboard pixel under the pointer on the stage, or `null`. */
  readonly cursor = signal<{ x: number; y: number } | null>(null);
  /** Runtime numbers for the inspector and the status bar. */
  readonly stats = signal<RuntimeStats>({ ms: 0, entities: 0, backend: "none", scale: 1, state: "" });
  /** The palette preset applied to the preview: `artboard` is the file's own colors. */
  readonly preset = signal("artboard");
  /** A confirmation being asked, if any. */
  readonly confirmation = signal<ConfirmSpec | null>(null);
  /** View model values while the scene plays. */
  readonly live = new LiveData();
  /** Animate mode: the open timeline and playhead, auto-key, onion skins, the dock tab and the machine preview. */
  readonly animate = new AnimateState();
  /** Component types whose inspector section is collapsed. */
  readonly collapsedSections = signal<ReadonlySet<string>>(new Set());
  /** Values copied from a component, ready to paste. */
  readonly clip = signal<ComponentClip | null>(null);
  /** Runs imports of PNG and Aseprite files. A page gives it a worker (`browserImporter`); the default works on the calling thread. */
  importer: ImportRunner = inlineImporter;
  /** The problems and notes of the last import, shown under the Import button. */
  readonly importNotes = signal<readonly Diagnostic[]>([]);
  /** How the colors of an imported image become palette characters. */
  readonly importPalette = signal<ImportOptions["palette"]>("auto");
  /** The Code mode tab: `null` is the `.grd` file, otherwise the path of a script. */
  readonly codeTab = signal<string | null>(null);
  /** Where Code mode should put the cursor: set by a Problems entry, a go to definition or a new script. `seq` makes the same place count again. */
  readonly codeGoto = signal<{ path: string; line: number; col: number; seq: number } | null>(null);
  private gotoSeq = 0;
  /** Whether the Problems list in Code mode is open. */
  readonly problemsOpen = signal(true);
  private readonly builtListeners = new Set<(e: { changed: string[]; modules: Readonly<Record<string, string>> }) => void>();
  private readonly saveHooks = new Set<() => void>();
  /** Ids of the hierarchy nodes that are collapsed (everything else is expanded). */
  readonly collapsed = signal<ReadonlySet<string>>(new Set());
  /** The hierarchy row that is in the tab order. */
  readonly hierarchyFocus = signal<string | null>(null);
  private readonly stopLayoutSync: () => void;

  constructor(
    readonly session: Session,
    store: KeyValueStore,
  ) {
    this.project = session.project;
    this.play = new PlaySession(this);
    this.doc = computed(() => session.project.value.activeDoc.value);
    this.layout = new Layout(store, session.project.peek().name.peek());
    let first = true;
    this.stopLayoutSync = effect(() => {
      const name = session.project.value.name.value;
      if (first) first = false;
      else this.layout.load(name);
    });
  }

  /** Shows a text prompt. */
  ask(spec: PromptSpec): void {
    this.prompt.value = spec;
  }

  /** Asks a yes/no question. */
  confirm(spec: ConfirmSpec): void {
    this.confirmation.value = spec;
  }

  closePrompt(): void {
    this.prompt.value = null;
  }

  /** Opens a script in Code mode. */
  openScript(path: string): void {
    this.codeTab.value = path.replace(/^\.\//, "");
    this.setMode("code");
  }

  /**
   * Shows a place of the source in Code mode: opens the file (a script, or a `.grd` document) and asks the editor to put the cursor at
   * the 1-based `line` and `col`.
   */
  gotoSource(path: string, line = 1, col = 1): void {
    const clean = path.replace(/^\.\//, "");
    if (/\.grd$/.test(clean)) {
      this.project.peek().activate(clean);
      this.codeTab.value = null;
    } else this.codeTab.value = clean;
    this.setMode("code");
    this.codeGoto.value = { path: clean, line, col, seq: ++this.gotoSeq };
  }

  /** Calls `fn` after each script build that compiled something (the play session hot-reloads from it). Returns the function that removes it. */
  onScriptsBuilt(fn: (e: { changed: string[]; modules: Readonly<Record<string, string>> }) => void): () => void {
    this.builtListeners.add(fn);
    return () => void this.builtListeners.delete(fn);
  }

  /** Called by the script pipeline. */
  emitScriptsBuilt(e: { changed: string[]; modules: Readonly<Record<string, string>> }): void {
    for (const fn of [...this.builtListeners]) fn(e);
  }

  /** Calls `fn` before the project is saved (Code mode builds the scripts and parses the text first). Returns the function that removes it. */
  onBeforeSave(fn: () => void): () => void {
    this.saveHooks.add(fn);
    return () => void this.saveHooks.delete(fn);
  }

  /** Chooses a tool and says which. */
  setTool(tool: Tool): void {
    if (this.tool.peek() === tool) return;
    this.tool.value = tool;
    announce(`${tool === "select" ? "Select" : TOOL_LABELS[tool]} tool`);
  }

  /**
   * Picks the paint color by number: 1 to 9 are the palette's opaque colors in order, 0 is the transparent one. Returns false
   * when the palette has no such color.
   */
  pickColorNumber(n: number): boolean {
    if (this.tool.peek() === "select") return false;
    const pal = paintPaletteOf(this);
    if (pal === null) return false;
    const c = n === 0 ? pal.colors.find((x) => x.color === null) : pal.colors.filter((x) => x.color !== null)[n - 1];
    if (c === undefined) return false;
    this.paint.color.value = c.char;
    announce(`Color ${c.char} ${c.color ?? "transparent"}`);
    return true;
  }

  setMode(mode: Mode): void {
    if (this.layout.mode.peek() === mode) return;
    this.layout.mode.value = mode;
    announce(`${mode[0]!.toUpperCase()}${mode.slice(1)} mode`);
  }

  /**
   * Whether the project may be saved, opened or replaced now. While the scene plays the document holds play-mode edits that
   * Stop will discard, so file actions wait; this says so (and announces it) when they cannot run.
   */
  canUseFiles(): boolean {
    if (this.play.state.peek() === "stopped") return true;
    announce("Stop playing first: the scene has play-mode changes that are not part of the project yet");
    return false;
  }

  /** Undoes the last change of the active document and says what was undone. */
  undo(): void {
    const label = this.doc.peek()?.undo() ?? null;
    announce(label === null ? "Nothing to undo" : `Undid ${label}`);
  }

  redo(): void {
    const label = this.doc.peek()?.redo() ?? null;
    announce(label === null ? "Nothing to redo" : `Redid ${label}`);
  }

  /** Runs a command by id (a shortcut, a menu item or a button). Commands the stage or play model own are handled by `onCommand`. */
  run(cmd: CommandId): void {
    if ((cmd === "save" || cmd === "saveAs" || cmd === "open") && !this.canUseFiles()) return;
    if (cmd === "save" || cmd === "saveAs") for (const h of [...this.saveHooks]) h();
    switch (cmd) {
      case "newScript":
        newScriptComponent(this, null);
        break;
      case "save":
        void this.session.save();
        break;
      case "saveAs":
        void this.session.saveAs();
        break;
      case "open":
        void this.session.open();
        break;
      case "undo":
        this.undo();
        break;
      case "redo":
        this.redo();
        break;
      case "modeDesign":
        this.setMode("design");
        break;
      case "modeAnimate":
        this.setMode("animate");
        break;
      case "modeCode":
        this.setMode("code");
        break;
      case "toolSelect":
        this.setTool("select");
        break;
      case "toolPencil":
      case "toolEraser":
      case "toolFill":
      case "toolPicker":
      case "toolLine":
      case "toolRect":
      case "toolMarquee":
        this.setTool(TOOL_OF_COMMAND[cmd]);
        break;
      case "color0":
      case "color1":
      case "color2":
      case "color3":
      case "color4":
      case "color5":
      case "color6":
      case "color7":
      case "color8":
      case "color9":
        this.pickColorNumber(Number(cmd.slice(5)));
        break;
      default:
        for (const h of this.handlers.slice()) if (h(cmd)) return;
    }
  }

  private readonly handlers: ((cmd: CommandId) => boolean)[] = [];

  /**
   * Registers a handler for the commands this class does not handle itself (play, stop, zoom). A handler returns true when it
   * took the command. Returns the function that removes it.
   */
  onCommand(handler: (cmd: CommandId) => boolean): () => void {
    this.handlers.push(handler);
    return () => {
      const i = this.handlers.indexOf(handler);
      if (i >= 0) this.handlers.splice(i, 1);
    };
  }

  dispose(): void {
    this.stopLayoutSync();
    this.layout.dispose();
    this.session.stop();
  }
}
