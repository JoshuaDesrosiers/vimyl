/**
 * The open project: its `.grd` documents, scripts, imported assets, the selection, and the component registry.
 * A project is a folder (`*.grd`, `scripts/*.ts`, images); `fromFiles` and `snapshot` convert to and from the
 * `ProjectFiles` map the io layer reads and writes.
 */
import { batch, computed, signal, type ReadonlySignal } from "@preact/signals-react";
import type { ComponentSchema, FileNode } from "@griddle/lang";
import { isGrdPath, isScriptPath, sameContent, toText, type FileContent, type ProjectFiles } from "../io/files";
import { Doc } from "./doc";
import type { scanScript as ScanScript } from "./script-scan";
import { buildRegistry } from "./schemas";
import { Selection } from "./selection";

/**
 * The static scan of scripts (component schemas read from the text) is a lazy chunk: the first frame does not need it (the
 * stage leaves script components out, and the inspector shows them once something is selected). Until it is loaded the
 * project knows only the schemas the scripts worker extracted. `loadScanner` resolves when it is there.
 */
let scanner: typeof ScanScript | null = null;
const scannerReady = signal(false);
let scannerLoading: Promise<void> | null = null;
export function loadScanner(): Promise<void> {
  scannerLoading ??= import("./script-scan").then((m) => {
    scanner = m.scanScript;
    scannerReady.value = true;
  });
  return scannerLoading;
}

/** A script file: its current text and the text last saved. */
export interface ScriptFile {
  path: string;
  text: string;
  saved: string;
}

/**
 * A project.
 *
 * @example
 * const project = Project.fromFiles("hud", files);
 * project.activeDoc.value?.run("Move", ops);
 */
export class Project {
  readonly name = signal("untitled");
  readonly docs = signal<readonly Doc[]>([]);
  readonly activePath = signal<string | null>(null);
  readonly scripts = signal<ReadonlyMap<string, ScriptFile>>(new Map());
  /** Imported images, fonts and other binary files, by path. */
  readonly assets = signal<ReadonlyMap<string, Uint8Array>>(new Map());
  /** Files the editor does not manage (a README, a `package.json`): kept and written back unchanged. */
  private extras = new Map<string, FileContent>();
  /** Schemas of script components supplied by the scripts worker (`editor-scripts`); they take the place of the static scan for that script. */
  readonly extractedSchemas = signal<ReadonlyMap<string, readonly ComponentSchema[]>>(new Map());
  readonly selection = new Selection();
  /** The artboard or prefab whose nodes the hierarchy and stage show. `null` means the first artboard. */
  readonly scope = signal<string | null>(null);
  private assetsDirty = signal(false);
  /** True for a project restored from a recovery draft: it differs from what is on disk in ways the editor cannot tell. */
  private restored = signal(false);
  private savedAssets = new Map<string, Uint8Array>();

  readonly activeDoc: ReadonlySignal<Doc | null> = computed(() => {
    const p = this.activePath.value;
    return this.docs.value.find((d) => d.path === p) ?? this.docs.value[0] ?? null;
  });

  /** Component schemas of the scripts: extracted ones when the worker has them, else the static scan of the text. */
  readonly scriptSchemas: ReadonlySignal<readonly ComponentSchema[]> = computed(() => {
    const extracted = this.extractedSchemas.value;
    const scan = scannerReady.value ? scanner : null;
    const out: ComponentSchema[] = [];
    for (const [path, s] of this.scripts.value) {
      const e = extracted.get(path);
      if (e !== undefined) out.push(...e);
      else if (scan !== null) out.push(...scan(s.text, `./${path}`).schemas);
    }
    return out;
  });

  readonly registry = computed(() => buildRegistry(this.scriptSchemas.value));

  /** True when anything differs from what was last saved or loaded. */
  readonly dirty: ReadonlySignal<boolean> = computed(() => {
    for (const d of this.docs.value) if (d.dirty.value) return true;
    for (const s of this.scripts.value.values()) if (s.text !== s.saved) return true;
    return this.assetsDirty.value || this.restored.value;
  });

  /** A number that changes whenever anything in the project changes (the autosaver compares it). */
  readonly revision: ReadonlySignal<number> = computed(() => {
    let n = 0;
    for (const d of this.docs.value) n += d.revision.value;
    for (const s of this.scripts.value.values()) n += s.text.length + 1;
    return n + this.docs.value.length * 1e6 + this.scripts.value.size * 1e3 + this.assets.value.size;
  });

  /** The active scope's name: the chosen one when it exists, else the first artboard. */
  readonly activeOwner: ReadonlySignal<string | null> = computed(() => {
    const doc = this.activeDoc.value;
    if (doc === null) return null;
    const file = doc.file.value;
    const want = this.scope.value;
    let first: string | null = null;
    for (const d of file.decls) {
      if (d.kind === "artboard") {
        if (d.name === want) return d.name;
        first ??= d.name;
      } else if (d.kind === "prefab" && d.name === want) return d.name;
    }
    return first;
  });

  /** Builds a project from files read from disk or a zip. Documents that do not parse open read-only. */
  static fromFiles(name: string, files: ProjectFiles): Project {
    void loadScanner();
    const p = new Project();
    const registry = () => p.registry.value;
    const docs: Doc[] = [];
    const scripts = new Map<string, ScriptFile>();
    const assets = new Map<string, Uint8Array>();
    for (const [path, content] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
      if (isGrdPath(path)) docs.push(Doc.open(path, toText(content), registry));
      else if (isScriptPath(path)) scripts.set(path, { path, text: toText(content), saved: toText(content) });
      else if (typeof content !== "string" && !path.endsWith("/")) assets.set(path, content);
      else p.extras.set(path, content);
    }
    batch(() => {
      p.name.value = name;
      p.scripts.value = scripts;
      p.assets.value = assets;
      p.docs.value = docs;
      p.activePath.value = docs[0]?.path ?? null;
    });
    p.savedAssets = new Map(assets);
    return p;
  }

  /** Makes `path` the active document (a file tab was chosen). The selection is cleared: it belongs to the previous document. */
  activate(path: string): void {
    if (this.activePath.peek() === path) return;
    batch(() => {
      this.activePath.value = path;
      this.scope.value = null;
      this.selection.clear();
    });
  }

  /** The document at `path`. */
  doc(path: string): Doc | null {
    return this.docs.peek().find((d) => d.path === path) ?? null;
  }

  /**
   * Opens `path` again from `text` (a document that did not parse when it was opened, and now does). The undo history starts over,
   * and the selection is cleared when it was the active document.
   */
  reopen(path: string, text: string): Doc {
    const d = Doc.open(path, text, () => this.registry.value);
    batch(() => {
      this.docs.value = this.docs.peek().map((x) => (x.path === path ? d : x));
      if (this.activePath.peek() === path) this.selection.clear();
    });
    return d;
  }

  /** Adds a document (a new `.grd` file) and makes it active. */
  addDoc(path: string, text: string): Doc {
    const d = Doc.open(path, text, () => this.registry.value);
    batch(() => {
      this.docs.value = [...this.docs.peek(), d];
      this.activate(path);
    });
    return d;
  }

  /** Sets the text of a script (creating it). `editor-scripts` calls this on every edit. */
  setScript(path: string, text: string): void {
    const cur = this.scripts.peek().get(path);
    const next = new Map(this.scripts.peek());
    next.set(path, { path, text, saved: cur?.saved ?? "" });
    this.scripts.value = next;
  }

  /** Adds or replaces an imported binary asset. */
  setAsset(path: string, bytes: Uint8Array): void {
    const next = new Map(this.assets.peek());
    next.set(path, bytes);
    batch(() => {
      this.assets.value = next;
      this.assetsDirty.value = true;
    });
  }

  /** Every file of the project as it would be saved now (documents as printed text). Used for zips and drafts. */
  snapshot(): ProjectFiles {
    const out: ProjectFiles = new Map(this.extras);
    for (const d of this.docs.peek()) out.set(d.path, d.text());
    for (const s of this.scripts.peek().values()) out.set(s.path, s.text);
    for (const [path, bytes] of this.assets.peek()) out.set(path, bytes);
    return out;
  }

  /** The files that differ from the last save: dirty documents (canonical text), changed scripts and new or changed assets. */
  changedFiles(): ProjectFiles {
    if (this.restored.peek()) return this.snapshot();
    const out: ProjectFiles = new Map();
    for (const d of this.docs.peek()) if (d.dirty.peek()) out.set(d.path, d.text());
    for (const s of this.scripts.peek().values()) if (s.text !== s.saved) out.set(s.path, s.text);
    for (const [path, bytes] of this.assets.peek()) {
      const before = this.savedAssets.get(path);
      if (before === undefined || !sameContent(before, bytes)) out.set(path, bytes);
    }
    return out;
  }

  /** Records that `written` (the result of `changedFiles()` or `snapshot()`) is on disk: everything it covers is clean. */
  markSaved(written: ProjectFiles): void {
    batch(() => {
      for (const d of this.docs.peek()) {
        const t = written.get(d.path);
        if (typeof t === "string") d.markSaved(t);
      }
      const scripts = new Map(this.scripts.peek());
      for (const [path, s] of scripts) {
        const t = written.get(path);
        if (typeof t === "string") scripts.set(path, { ...s, saved: t });
      }
      this.scripts.value = scripts;
      this.savedAssets = new Map(this.assets.peek());
      this.assetsDirty.value = false;
      this.restored.value = false;
    });
  }

  /** Marks the whole project unsaved (it was restored from a recovery draft); the next save writes every file. */
  markUnsaved(): void {
    this.restored.value = true;
  }

  /** The AST of the active document, or `null`. */
  file(): FileNode | null {
    return this.activeDoc.peek()?.file.peek() ?? null;
  }

  /** Selects the first artboard's scope: used after opening. */
  resetView(): void {
    batch(() => {
      this.scope.value = null;
      this.selection.clear();
    });
  }
}
