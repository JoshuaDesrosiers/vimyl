/**
 * The project session: opening and saving a project through whatever the browser offers.
 *
 * - File System Access API (Chromium): open a folder, save changed files back into it.
 * - Everywhere else: open a `.zip`, save by downloading one.
 * - Always: an autosaver writes a recovery draft to IndexedDB every 2 s while there are unsaved changes.
 *
 * Every failure is a value (`{ ok: false, message }`) and is announced, never thrown at the user.
 */
import { signal } from "@preact/signals-react";
import { Project } from "../model/project";
import { Autosaver, findDrafts, type Timers } from "./autosave";
import { isGrdPath, type ProjectFiles } from "./files";
import { pickDirectory, readDirectory, writeFiles, type FsDirHandle } from "./fs-access";
import { draftFiles, type Draft, type DraftStore } from "./draft";
/** The zip code (fflate, about 14 kB gzipped) loads when a zip is opened or exported, not with the page. */
const zip = (): Promise<typeof import("./zip")> => import("./zip");

/** What the session needs from the page. Replaced by fakes in tests. */
export interface SessionEnv {
  /** True when a folder can be opened and saved in place. */
  supportsDirectory(): boolean;
  /** Shows the folder picker. `null` when cancelled. */
  pickDirectory(): Promise<FsDirHandle | null>;
  /** Shows the file picker. `null` when cancelled. */
  pickFile(accept: string): Promise<{ name: string; bytes: Uint8Array } | null>;
  /** Hands a file to the user (a download). */
  download(name: string, bytes: Uint8Array, mime: string): void;
  drafts: DraftStore;
  /** Tells the live region something happened. */
  announce(message: string): void;
  timers?: Timers;
  now?: () => number;
}

/** The outcome of a session action. */
export type SessionResult = { ok: true; message: string } | { ok: false; message: string };

const ok = (message: string): SessionResult => ({ ok: true, message });
const fail = (message: string): SessionResult => ({ ok: false, message });
const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The empty project a new session starts with: one artboard. */
export const NEW_PROJECT_TEXT = 'griddle 1\n\npalette main {\n  .  transparent\n  k  #1a1c2c\n  w  #f4f4f4\n}\n\nartboard Main 96x64 bg=k {\n  camera main {\n    Camera { }\n  }\n}\n';

/**
 * The open project and the ways to open and save it.
 *
 * @example
 * const session = new Session(Project.fromFiles("untitled", files), env);
 * await session.save();
 */
export class Session {
  readonly project = signal<Project>(null as unknown as Project);
  /** The folder the project was opened from or saved to, when the File System Access API is in use. */
  readonly dir = signal<FsDirHandle | null>(null);
  /** True while an open or save is running. */
  readonly busy = signal(false);
  /** The draft found at startup that the user has not yet restored or dismissed. */
  readonly pendingDraft = signal<Draft | null>(null);
  private autosaver: Autosaver;

  constructor(project: Project, private readonly env: SessionEnv) {
    this.project.value = project;
    this.autosaver = this.makeAutosaver();
  }

  private makeAutosaver(): Autosaver {
    const a = new Autosaver(
      {
        name: () => this.project.peek().name.peek(),
        dirty: () => this.project.peek().dirty.peek(),
        revision: () => this.project.peek().revision.peek(),
        snapshot: () => this.project.peek().snapshot(),
      },
      this.env.drafts,
      this.env.timers,
      undefined,
      this.env.now,
    );
    a.onError = (e) => this.env.announce(`Could not write the recovery draft: ${reason(e)}`);
    return a;
  }

  /** Starts the recovery autosaver and looks for a draft left by an earlier session. */
  async start(): Promise<void> {
    this.autosaver.start();
    try {
      const drafts = await findDrafts(this.env.drafts);
      const mine = drafts.find((d) => d.key === this.project.peek().name.peek()) ?? drafts[0] ?? null;
      this.pendingDraft.value = mine;
      if (mine !== null) this.env.announce(`Unsaved changes of ${mine.name} were recovered. Restore or dismiss them.`);
    } catch {
      // No IndexedDB: the draft store is memory only, nothing to recover.
    }
  }

  stop(): void {
    this.autosaver.stop();
  }

  /** Writes a draft now (for tests, and before the page is hidden). */
  flushDraft(): Promise<boolean> {
    return this.autosaver.tick();
  }

  /** Replaces the open project with the one in `draft` (marked unsaved, so it can be saved). */
  async restoreDraft(draft: Draft): Promise<SessionResult> {
    const files = draftFiles(draft);
    return this.replace(draft.name, files, `Restored ${draft.name} from the recovery draft`, true);
  }

  /** Forgets the pending draft. */
  async dismissDraft(): Promise<void> {
    const d = this.pendingDraft.peek();
    this.pendingDraft.value = null;
    if (d !== null) await this.env.drafts.delete(d.key);
  }

  private replace(name: string, files: ProjectFiles, message: string, unsaved = false): SessionResult {
    if (![...files.keys()].some(isGrdPath)) return fail(`${name} has no .grd file`);
    const p = Project.fromFiles(name, files);
    if (unsaved) {
      // The draft held changes that were never saved: mark every document dirty by making the project differ from disk.
      p.markUnsaved();
    }
    this.project.value = p;
    this.pendingDraft.value = null;
    this.env.announce(message);
    return ok(message);
  }

  /** Starts a new project with one artboard. */
  newProject(name = "untitled"): SessionResult {
    this.dir.value = null;
    return this.replace(name, new Map([["main.grd", NEW_PROJECT_TEXT]]), `New project ${name}`);
  }

  /** Opens a project folder (File System Access) or, without it, a `.zip`. */
  async open(): Promise<SessionResult> {
    return this.env.supportsDirectory() ? this.openFolder() : this.openZip();
  }

  async openFolder(): Promise<SessionResult> {
    this.busy.value = true;
    try {
      const dir = await this.env.pickDirectory();
      if (dir === null) return fail("Open cancelled");
      const files = await readDirectory(dir);
      const r = this.replace(dir.name, files, `Opened ${dir.name}`);
      if (r.ok) this.dir.value = dir;
      else this.env.announce(r.message);
      return r;
    } catch (e) {
      const m = `Could not open the folder: ${reason(e)}`;
      this.env.announce(m);
      return fail(m);
    } finally {
      this.busy.value = false;
    }
  }

  async openZip(): Promise<SessionResult> {
    this.busy.value = true;
    try {
      const f = await this.env.pickFile(".zip,application/zip");
      if (f === null) return fail("Open cancelled");
      const z = (await zip()).unzipProject(f.bytes);
      if (z === null) {
        const m = `${f.name} is not a valid zip file`;
        this.env.announce(m);
        return fail(m);
      }
      const name = z.folder ?? f.name.replace(/\.zip$/i, "");
      this.dir.value = null;
      const r = this.replace(name, z.files, `Opened ${name}${z.skipped.length > 0 ? `, ${z.skipped.length} unsafe or oversized files skipped` : ""}`);
      if (!r.ok) this.env.announce(r.message);
      return r;
    } catch (e) {
      const m = `Could not open the zip: ${reason(e)}`;
      this.env.announce(m);
      return fail(m);
    } finally {
      this.busy.value = false;
    }
  }

  /** Saves: into the open folder when there is one, else asks for a folder (File System Access) or downloads a zip. */
  async save(): Promise<SessionResult> {
    const dir = this.dir.peek();
    if (dir === null) return this.env.supportsDirectory() ? this.saveAs() : this.exportZip();
    this.busy.value = true;
    try {
      const project = this.project.peek();
      const changed = project.changedFiles();
      if (changed.size === 0) {
        this.env.announce("Nothing to save");
        return ok("Nothing to save");
      }
      await writeFiles(dir, changed);
      project.markSaved(changed);
      await this.autosaver.discard();
      const m = `Saved ${[...changed.keys()].join(", ")}`;
      this.env.announce(m);
      return ok(m);
    } catch (e) {
      const m = `Could not save: ${reason(e)}`;
      this.env.announce(m);
      return fail(m);
    } finally {
      this.busy.value = false;
    }
  }

  /** Saves the whole project into a folder the user picks. */
  async saveAs(): Promise<SessionResult> {
    if (!this.env.supportsDirectory()) return this.exportZip();
    this.busy.value = true;
    try {
      const dir = await this.env.pickDirectory();
      if (dir === null) return fail("Save cancelled");
      const project = this.project.peek();
      const all = project.snapshot();
      await writeFiles(dir, all);
      project.markSaved(all);
      this.dir.value = dir;
      await this.autosaver.discard();
      const m = `Saved ${project.name.peek()} to ${dir.name}`;
      this.env.announce(m);
      return ok(m);
    } catch (e) {
      const m = `Could not save: ${reason(e)}`;
      this.env.announce(m);
      return fail(m);
    } finally {
      this.busy.value = false;
    }
  }

  /** Downloads the project as a `.zip` (the save of browsers without folder access). */
  async exportZip(): Promise<SessionResult> {
    try {
      const project = this.project.peek();
      const all = project.snapshot();
      const name = `${project.name.peek()}.zip`;
      this.env.download(name, (await zip()).zipProject(all), "application/zip");
      project.markSaved(all);
      await this.autosaver.discard();
      const m = `Downloaded ${name}`;
      this.env.announce(m);
      return ok(m);
    } catch (e) {
      const m = `Could not make the zip: ${reason(e)}`;
      this.env.announce(m);
      return fail(m);
    }
  }
}

/** The environment of a real page. */
export function browserEnv(w: Window & typeof globalThis, drafts: DraftStore, announce: (m: string) => void): SessionEnv {
  return {
    supportsDirectory: () => typeof (w as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function",
    pickDirectory: () => pickDirectory(w as unknown as Parameters<typeof pickDirectory>[0]),
    pickFile: (accept) =>
      new Promise((resolve) => {
        const input = w.document.createElement("input");
        input.type = "file";
        input.accept = accept;
        input.onchange = async () => {
          const f = input.files?.[0];
          resolve(f === undefined ? null : { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
        };
        input.oncancel = () => resolve(null);
        input.click();
      }),
    download: (name, bytes, mime) => {
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
      const a = w.document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    drafts,
    announce,
  };
}
