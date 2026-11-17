/**
 * Everything Code mode owns while it is open: the script pipeline (compile, schemas, hot reload), the TypeScript service, one
 * `SourceSync` per `.grd` document and the Problems list. It is created the first time Code mode opens (the chunk it lives in loads
 * then), and its workers start on first use, so none of it is part of the editor's first load (R4.2).
 */
import { computed, effect, signal, type ReadonlySignal } from "@preact/signals-react";
import type { Diagnostic } from "@griddle/lang";
import type { Editor } from "../app/editor";
import { announce } from "../theme/announce";
import type { ScriptBuilder } from "../play/script-build";
import { WorkerScriptBuilder, type WorkerLike } from "../play/script-build";
import { countComponentRefs, renameComponent } from "./rename";
import { problemsOf, type Problem } from "./problems";
import { SourceSync } from "./round-trip";
import { SchemaClient } from "./schema-extract";
import { ScriptPipeline, type RenameCandidate, type SchemaSource } from "./script-pipeline";
import type { TsClient } from "./ts-client";
import type { TsDiagnostic } from "./ts/ts-service";

/** What Code mode needs from the page: workers, behind interfaces a test replaces. */
export interface CodeServices {
  builder: ScriptBuilder;
  schemas: SchemaSource;
  /** The TypeScript service; created on first use. */
  ts(): TsClient;
}

/** The services of a real page. */
export async function browserServices(editor: Editor): Promise<CodeServices> {
  const { TsClient } = await import("./ts-client");
  let client: TsClient | null = null;
  return {
    // The play session's compiler worker is shared, so esbuild's wasm is loaded once.
    builder: editor.play.builder ?? new WorkerScriptBuilder(() => new Worker(new URL("../play/build.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike),
    schemas: new SchemaClient(() => new Worker(new URL("./schema.worker.ts", import.meta.url), { type: "module" })),
    ts: () => (client ??= new TsClient(() => new Worker(new URL("./ts.worker.ts", import.meta.url), { type: "module" }))),
  };
}

/**
 * The state of Code mode.
 *
 * @example
 * const code = new CodeSession(editor, services);
 * code.sync("hud.grd").edit(text);
 */
export class CodeSession {
  readonly pipeline: ScriptPipeline;
  /** Type errors by script, for the active script tab. */
  readonly types = signal<ReadonlyMap<string, { text: string; diagnostics: readonly TsDiagnostic[] }>>(new Map());
  /** Every problem of the project, errors first. */
  readonly problems: ReadonlySignal<Problem[]>;
  /** Syntax problems of the text being edited, by file path. */
  readonly syntax = signal<ReadonlyMap<string, readonly Diagnostic[]>>(new Map());
  private readonly syncs = new Map<string, SourceSync>();
  private readonly offs: (() => void)[] = [];
  private typeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly editor: Editor,
    readonly services: CodeServices,
  ) {
    this.pipeline = new ScriptPipeline(editor.project.peek(), services.builder, services.schemas);
    this.offs.push(this.pipeline.onBuilt((e) => editor.emitScriptsBuilt(e)));
    this.offs.push(this.pipeline.onRename((r) => this.offerRename(r)));
    this.offs.push(
      editor.onBeforeSave(() => {
        for (const s of this.syncs.values()) s.flush();
        void this.pipeline.flush();
      }),
    );
    this.problems = computed(() => {
      const project = editor.project.value;
      const grd = new Map<string, readonly Diagnostic[]>();
      for (const d of project.docs.value) {
        const own = this.syntax.value.get(d.path);
        grd.set(d.path, own !== undefined && own.some((x) => x.severity === "error") ? own : d.problems.value);
      }
      return problemsOf({ grd, scripts: this.pipeline.problems.value, types: this.types.value, runtime: editor.play.diagnostics.value });
    });
    void this.pipeline.start();
    // Type checking follows the scripts' text, after a pause.
    this.offs.push(
      effect(() => {
        void editor.project.value.scripts.value;
        this.scheduleTypes();
      }),
    );
  }

  /** The text/AST link of a `.grd` document. */
  sync(path: string): SourceSync {
    let s = this.syncs.get(path);
    if (s === undefined) {
      s = new SourceSync(this.editor.project.peek(), path);
      const made = s;
      this.offs.push(effect(() => void (this.syntax.value = new Map(this.syntax.peek()).set(path, made.problems.value))));
      this.syncs.set(path, s);
    }
    return s;
  }

  /** Asks for the type errors of the active script soon. */
  scheduleTypes(): void {
    if (this.typeTimer !== null) clearTimeout(this.typeTimer);
    this.typeTimer = setTimeout(() => {
      this.typeTimer = null;
      void this.checkTypes();
    }, 400);
  }

  /** Sends the scripts to the TypeScript service and collects the type errors of every script. */
  async checkTypes(): Promise<void> {
    const scripts = this.editor.project.peek().scripts.peek();
    const ts = this.services.ts();
    await ts.sync(new Map([...scripts].map(([p, s]) => [p, s.text])));
    const next = new Map<string, { text: string; diagnostics: readonly TsDiagnostic[] }>();
    for (const [path, s] of scripts) next.set(path, { text: s.text, diagnostics: await ts.diagnostics(path) });
    this.types.value = next;
  }

  private offerRename(r: RenameCandidate): void {
    const project = this.editor.project.peek();
    let refs = 0;
    for (const d of project.docs.peek()) refs += countComponentRefs(d.file.peek(), r.from);
    if (refs === 0) return;
    this.editor.confirm({
      title: "Rename component",
      message: `${r.path} now declares ${r.to} instead of ${r.from}. Update ${refs} ${refs === 1 ? "reference" : "references"} in the project's .grd files?`,
      confirm: "Update references",
      onConfirm: () => {
        let done = 0;
        for (const d of project.docs.peek()) {
          const next = renameComponent(d.file.peek(), r.from, r.to);
          if (next !== d.file.peek() && d.run(`Rename ${r.from} to ${r.to}`, [{ t: "restoreFile", file: next }])) done++;
        }
        announce(`Renamed ${r.from} to ${r.to} in ${done} ${done === 1 ? "file" : "files"}`);
      },
    });
  }

  dispose(): void {
    if (this.typeTimer !== null) clearTimeout(this.typeTimer);
    for (const off of this.offs) off();
    for (const s of this.syncs.values()) s.dispose();
    this.pipeline.dispose();
  }
}

const sessions = new WeakMap<Editor, Promise<CodeSession>>();

/** The Code mode session of an editor, made on first use with the real workers (or with `services`). */
export function codeSessionOf(editor: Editor, services?: CodeServices): Promise<CodeSession> {
  let s = sessions.get(editor);
  if (s === undefined) {
    s = (services !== undefined ? Promise.resolve(services) : browserServices(editor)).then((v) => new CodeSession(editor, v));
    sessions.set(editor, s);
  }
  return s;
}
