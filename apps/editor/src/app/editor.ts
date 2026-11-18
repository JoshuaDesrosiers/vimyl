/**
 * The editor: one object that owns the session (project, files), the layout, and the app-wide actions. Panels read its
 * signals and call its methods; nothing else holds state that two panels share.
 */
import { batch, computed, effect, signal, untracked, type ReadonlySignal } from "@preact/signals-react";
import { Layout, type KeyValueStore, type Mode } from "../layout/layout";
import type { Diagnostic } from "@griddle/lang";
import type { ImportRunner } from "../import/import-client";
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
import { Tabs, type DocTab, type TabTarget } from "../model/tabs";

/** The sections of the left sidebar (one shows at a time, chosen on the icon rail). */
export type SideView = "hierarchy" | "assets" | "scripts" | "animations" | "data";

/** What the center column shows for the active tab: the stage (artboards, prefabs), the code editor, or the drawing editor. */
export type CenterView = "stage" | "code" | "draw";

/** A sprite opened in the floating "Quick edit" editor (a context-menu action), and where to show it. */
export interface QuickEdit {
  doc: string;
  sprite: string;
  x: number;
  y: number;
}

/** The storage key of a project's open tabs. */
export function tabsKey(project: string): string {
  return `griddle:tabs:${project}`;
}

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
  importer: ImportRunner = {
    // On the calling thread, the importer loaded on first use (not part of the first load).
    run: (request) => import("../import/import-core").then((m) => m.importFile(request)),
    dispose: () => undefined,
  };
  /** Bumped by the Assets "+" menu's Import items: the Import control opens the file picker. */
  readonly importRequest = signal(0);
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
  /** The document tabs of the center column (artboards, prefabs, sources, scripts, sprites). */
  readonly tabs = new Tabs();
  /** The active tab, or `null` when every tab is closed. */
  readonly activeTab: ReadonlySignal<DocTab | null> = computed(() => {
    const id = this.tabs.active.value;
    return this.tabs.list.value.find((t) => t.id === id) ?? null;
  });
  /** What the center column shows. */
  readonly view: ReadonlySignal<CenterView> = computed(() => {
    const k = this.activeTab.value?.kind;
    return k === "script" || k === "source" ? "code" : k === "sprite" ? "draw" : "stage";
  });
  /** Whether the Quick open list (Ctrl+P: any artboard, prefab, sprite, script or source by name) is showing. */
  readonly quickOpen = signal(false);
  /** Whether the keyboard shortcuts sheet (`?`) is open. */
  readonly shortcutsOpen = signal(false);
  /** The section the left sidebar shows. */
  readonly sideView = signal<SideView>("hierarchy");
  /** The sprite open in the Quick edit popover, if any. */
  readonly quickEdit = signal<QuickEdit | null>(null);
  /**
   * Painting straight on the stage. Off: the owner moved painting into drawing tabs. The stage's painting engine (hit testing,
   * nine-slice and progress mapping) is kept and tested with this on; the UI never turns it on.
   */
  readonly stagePaint = signal(false);
  /** Paint tools work only in a drawing tab or the Quick edit popover; elsewhere they are shown disabled. */
  readonly canPaint: ReadonlySignal<boolean> = computed(() => this.view.value === "draw" || this.quickEdit.value !== null || this.stagePaint.value);
  /** The mode the stage was in (Design or Animate) before a code tab took over. */
  private stageMode: "design" | "animate" = "design";
  private readonly stopTabs: (() => void)[] = [];

  constructor(
    readonly session: Session,
    private readonly store: KeyValueStore,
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
    const m = this.layout.mode.peek();
    this.stageMode = m === "animate" ? "animate" : "design";
    // A new project: its saved tabs, or its first artboard.
    this.stopTabs.push(
      effect(() => {
        const p = session.project.value;
        const name = p.name.value;
        untracked(() => this.restoreTabs(p, name));
      }),
    );
    // Tabs to project: the active tab decides the document, the scope and the mode.
    this.stopTabs.push(
      effect(() => {
        const t = this.activeTab.value;
        untracked(() => this.applyTab(t));
      }),
    );
    // Project to tabs: when something else changes the scope (a prefab chosen elsewhere, a test, an older panel), the stage
    // tab follows, so the strip always says what the stage shows.
    this.stopTabs.push(
      effect(() => {
        const p = session.project.value;
        const doc = p.activeDoc.value;
        const owner = p.activeOwner.value;
        untracked(() => {
          if (doc === null || owner === null || this.view.peek() !== "stage") return;
          const kind = doc.file.peek().decls.some((d) => d.kind === "prefab" && d.name === owner) ? "prefab" : "artboard";
          const cur = this.tabs.current();
          if (cur !== null && cur.kind === kind && cur.doc === doc.path && cur.name === owner) return;
          this.tabs.open({ kind, doc: doc.path, name: owner });
        });
      }),
    );
    // Editing what a preview tab shows keeps it open (an IDE does the same).
    let lastRev = -1;
    this.stopTabs.push(
      effect(() => {
        const rev = session.project.value.revision.value;
        untracked(() => {
          const t = this.tabs.current();
          if (lastRev >= 0 && rev !== lastRev && t !== null && t.preview) this.tabs.keep(t.id);
          lastRev = rev;
        });
      }),
    );
    // Persist the open tabs per project.
    this.stopTabs.push(
      effect(() => {
        const list = this.tabs.list.value;
        const active = this.tabs.active.value;
        const name = untracked(() => session.project.value.name.value);
        try {
          this.store.setItem(tabsKey(name), JSON.stringify({ tabs: list, active }));
        } catch {
          /* storage full or blocked: tabs are a convenience */
        }
      }),
    );
    // Tabs whose artboard, prefab, sprite or script is gone close by themselves.
    this.stopTabs.push(
      effect(() => {
        const p = session.project.value;
        const docs = p.docs.value;
        const scripts = p.scripts.value;
        const files = docs.map((d) => ({ path: d.path, file: d.file.value }));
        untracked(() =>
          this.tabs.prune((t) => {
            if (t.kind === "script") return scripts.has(t.name);
            const f = files.find((x) => x.path === t.doc);
            if (f === undefined) return false;
            if (t.kind === "source") return true;
            const kind = t.kind === "artboard" ? "artboard" : t.kind === "prefab" ? "prefab" : "sprite";
            return f.file.decls.some((d) => d.kind === kind && d.name === t.name);
          }),
        );
      }),
    );
  }

  /** Opens the tabs saved for a project, keeping only those that still exist; with none, its first artboard. */
  private restoreTabs(p: Project, name: string): void {
    let saved: unknown = null;
    try {
      const raw = this.store.getItem(tabsKey(name));
      saved = raw === null ? null : JSON.parse(raw);
    } catch {
      saved = null;
    }
    const s = saved as { tabs?: unknown; active?: unknown } | null;
    if (s !== null && typeof s === "object" && Array.isArray(s.tabs)) {
      this.tabs.restore({ tabs: s.tabs as DocTab[], active: typeof s.active === "string" ? s.active : null });
    } else this.tabs.restore({ tabs: [], active: null });
    const doc = p.activeDoc.peek();
    const owner = p.activeOwner.peek();
    if (this.tabs.list.peek().length === 0 && doc !== null && owner !== null) this.tabs.open({ kind: "artboard", doc: doc.path, name: owner });
  }

  /**
   * Opens a tab and shows it. `preview` opens it in italics, to be replaced by the next preview (a single click in a list);
   * a double click opens it for good.
   */
  openTab(target: TabTarget, opts: { preview?: boolean } = {}): DocTab {
    const t = this.tabs.open(target, opts);
    announce(`${t.preview ? "Previewing" : "Opened"} ${t.name.replace(/^.*\//, "")}`);
    return t;
  }

  /** Closes a tab (the most recently used one left becomes active). */
  closeTab(id: string): void {
    const t = this.tabs.get(id);
    if (t === null) return;
    this.tabs.close(id);
    announce(`Closed ${t.name.replace(/^.*\//, "")}`);
  }

  /** Makes the project, the mode and the tool match a tab. */
  private applyTab(t: DocTab | null): void {
    const p = this.project.peek();
    const mode = this.layout.mode.peek();
    batch(() => {
      if (t === null) return;
      if (t.kind === "script") {
        this.codeTab.value = t.name;
        if (mode !== "code") this.layout.mode.value = "code";
      } else if (t.kind === "source") {
        if (t.doc !== null) p.activate(t.doc);
        this.codeTab.value = null;
        if (mode !== "code") this.layout.mode.value = "code";
      } else {
        if (t.doc !== null) p.activate(t.doc);
        if (t.kind === "artboard" || t.kind === "prefab") {
          if (p.scope.peek() !== t.name) {
            p.scope.value = t.name;
            if (t.kind === "prefab") p.selection.set([{ kind: "prefab", name: t.name }]);
            else p.selection.clear();
          }
        }
        if (mode === "code") this.layout.mode.value = this.stageMode;
      }
      if (t.kind !== "sprite" && this.quickEdit.peek() === null && !this.stagePaint.peek() && this.tool.peek() !== "select") this.tool.value = "select";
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

  /** Opens a script in a tab. */
  openScript(path: string): void {
    this.openTab({ kind: "script", doc: null, name: path.replace(/^\.\//, "") });
  }

  /**
   * Shows a place of the source in Code mode: opens the file (a script, or a `.grd` document) and asks the editor to put the cursor at
   * the 1-based `line` and `col`.
   */
  gotoSource(path: string, line = 1, col = 1): void {
    const clean = path.replace(/^\.\//, "");
    if (/\.grd$/.test(clean)) this.openTab({ kind: "source", doc: clean, name: clean });
    else this.openTab({ kind: "script", doc: null, name: clean });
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

  /** Chooses a tool and says which. Paint tools need a drawing tab (or Quick edit): elsewhere they say so and do nothing. */
  setTool(tool: Tool): void {
    if (this.tool.peek() === tool) return;
    if (tool !== "select" && !this.canPaint.peek()) {
      announce("Open a sprite to draw: double-click it in Assets");
      return;
    }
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

  /**
   * Design and Animate are modes of the stage: choosing one while a code or drawing tab is active goes back to the last stage
   * tab. "code" opens the active document's `.grd` source as a tab.
   */
  setMode(mode: Mode): void {
    if (mode === "code") {
      const doc = this.doc.peek();
      if (doc !== null) this.openTab({ kind: "source", doc: doc.path, name: doc.path });
      return;
    }
    this.stageMode = mode;
    if (this.view.peek() !== "stage") {
      const back = this.tabs.recent().map((id) => this.tabs.get(id)).find((t) => t !== null && (t.kind === "artboard" || t.kind === "prefab"));
      const doc = this.doc.peek();
      const owner = this.project.peek().activeOwner.peek();
      if (back !== undefined && back !== null) this.tabs.activate(back.id);
      else if (doc !== null && owner !== null) this.tabs.open({ kind: "artboard", doc: doc.path, name: owner });
    }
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
      case "tabClose": {
        const t = this.tabs.current();
        if (t !== null) this.closeTab(t.id);
        break;
      }
      case "tabReopen": {
        const t = this.tabs.reopen();
        announce(t === null ? "No closed tab to reopen" : `Reopened ${t.name.replace(/^.*\//, "")}`);
        break;
      }
      case "tabNext":
      case "tabPrev": {
        const t = this.tabs.neighbour(cmd === "tabNext" ? 1 : -1);
        if (t !== null) {
          this.tabs.activate(t.id);
          announce(t.name.replace(/^.*\//, ""));
        }
        break;
      }
      case "tabMoveLeft":
      case "tabMoveRight": {
        const t = this.tabs.current();
        if (t !== null) {
          const at = this.tabs.list.peek().findIndex((x) => x.id === t.id);
          this.tabs.move(t.id, at + (cmd === "tabMoveRight" ? 1 : -1));
        }
        break;
      }
      case "quickOpen":
        this.quickOpen.value = true;
        break;
      case "shortcuts":
        this.shortcutsOpen.value = true;
        break;
      case "side1":
      case "side2":
      case "side3":
      case "side4":
      case "side5": {
        const order: SideView[] = ["hierarchy", "assets", "scripts", "animations", "data"];
        this.sideView.value = order[Number(cmd.slice(4)) - 1]!;
        announce(`${this.sideView.peek()} sidebar`);
        break;
      }
      case "framePrev":
      case "frameNext": {
        // In a drawing tab: the previous or next frame of the sprite (wrapping), as Aseprite's , and . do.
        const t = this.activeTab.peek();
        const doc = this.doc.peek();
        if (t === null || t.kind !== "sprite" || doc === null) break;
        const sprite = doc.file.peek().decls.find((d) => d.kind === "sprite" && d.name === t.name);
        const count = sprite !== undefined && sprite.kind === "sprite" ? sprite.frames.length : 0;
        if (count < 2) break;
        const c = this.paint.frameChoice.peek();
        const cur = c !== null && c.sprite === t.name ? c.frame : 0;
        const next = (cur + (cmd === "frameNext" ? 1 : -1) + count) % count;
        this.paint.frameChoice.value = { sprite: t.name, frame: next };
        announce(`Frame ${next + 1} of ${count}`);
        break;
      }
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
    for (const stop of this.stopTabs) stop();
    this.stopLayoutSync();
    this.layout.dispose();
    this.session.stop();
  }
}
