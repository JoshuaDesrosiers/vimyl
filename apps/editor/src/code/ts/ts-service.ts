/**
 * The TypeScript language service of Code mode: diagnostics, completions and go to definition for the project's scripts, with
 * the types of `@griddle/engine`, `@griddle/physics` and `@griddle/fx` preloaded.
 *
 * It runs in `ts.worker.ts` so type checking never blocks the editor's main thread; this file is the service itself, free of
 * workers and the DOM, so the same code is tested in Node. Nothing here runs a script: it only reads their text.
 */
import ts from "typescript";

/** A diagnostic as a range of the file. */
export interface TsDiagnostic {
  from: number;
  to: number;
  severity: "error" | "warning" | "info";
  message: string;
  code: number;
}

/** One completion. */
export interface TsCompletion {
  label: string;
  /** CodeMirror's completion type. */
  type: string;
  detail?: string;
  sort: string;
}

/** Where a definition is. `path` is `null` for declarations in the engine's typings (they cannot be edited). */
export interface TsDefinition {
  /** A project script (`scripts/PlayerController.ts`) or a typings file (`/typings/core/component.d.ts`). */
  path: string;
  from: number;
  to: number;
  /** True for a file of the project (it can be opened in a tab). */
  editable: boolean;
}

/** Where scripts live in the service's virtual file system. */
export const PROJECT_ROOT = "/project/";

/** What the service is built from. */
export interface ServiceFiles {
  /** TypeScript's own `lib.*.d.ts` files by file name (`lib.es2022.d.ts`). */
  libs: Readonly<Record<string, string>>;
  /** Declaration files of the engine packages by absolute virtual path (`/typings/core/index.d.ts`). */
  typings: Readonly<Record<string, string>>;
}

/** Declarations of the few globals a script may use that no ES library declares. */
const GLOBALS = `declare const console: { log(...a: unknown[]): void; info(...a: unknown[]): void; warn(...a: unknown[]): void; error(...a: unknown[]): void };
declare const performance: { now(): number };
`;

/** The mapping that lets scripts import the engine under its public names. */
export const PATHS: Record<string, string[]> = {
  "@griddle/engine": ["/typings/core/index.d.ts"],
  "@griddle/core": ["/typings/core/index.d.ts"],
  "@griddle/physics": ["/typings/physics/index.d.ts"],
  "@griddle/fx": ["/typings/fx/index.d.ts"],
  "@griddle/lang": ["/typings/lang/index.d.ts"],
  "@griddle/render": ["/typings/render/index.d.ts"],
};

const KIND: Record<string, string> = {
  class: "class",
  interface: "interface",
  enum: "enum",
  function: "function",
  method: "method",
  property: "property",
  getter: "property",
  setter: "property",
  var: "variable",
  let: "variable",
  const: "variable",
  parameter: "variable",
  keyword: "keyword",
  module: "namespace",
  type: "type",
  alias: "variable",
};

/**
 * The language service over the project's scripts.
 *
 * @example
 * const svc = new ScriptService({ libs, typings });
 * svc.setFile("scripts/Mover.ts", source);
 * svc.diagnostics("scripts/Mover.ts"); // [{ from: 61, to: 70, severity: "error", message: "...", code: 2322 }]
 */
export class ScriptService {
  private readonly files = new Map<string, { text: string; version: number }>();
  private readonly service: ts.LanguageService;
  private readonly options: ts.CompilerOptions;

  constructor(private readonly sources: ServiceFiles) {
    this.options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      // Standard (TC39) decorators, as the engine's `@field` uses.
      experimentalDecorators: false,
      // The language service takes lib file names, not the names `--lib` takes.
      lib: ["lib.es2022.d.ts", "lib.esnext.decorators.d.ts"],
      types: [],
      baseUrl: "/",
      paths: PATHS,
      allowImportingTsExtensions: true,
    };
    const host: ts.LanguageServiceHost = {
      getCompilationSettings: () => this.options,
      getScriptFileNames: () => [...this.files.keys()].concat("/typings/globals.d.ts"),
      getScriptVersion: (f) => String(this.files.get(f)?.version ?? 0),
      getScriptSnapshot: (f) => {
        const text = this.read(f);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getCurrentDirectory: () => "/",
      getDefaultLibFileName: () => "/lib/lib.es2022.d.ts",
      fileExists: (f) => this.read(f) !== undefined,
      readFile: (f) => this.read(f),
      directoryExists: () => true,
      getDirectories: () => [],
    };
    this.service = ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  private read(file: string): string | undefined {
    const own = this.files.get(file);
    if (own !== undefined) return own.text;
    if (file === "/typings/globals.d.ts") return GLOBALS;
    if (file.startsWith("/typings/")) return this.sources.typings[file];
    if (file.startsWith("/lib/")) return this.sources.libs[file.slice(5)];
    return undefined;
  }

  private virtual(path: string): string {
    return path.startsWith("/") ? path : `${PROJECT_ROOT}${path}`;
  }

  /** Sets (adds or replaces) a script. */
  setFile(path: string, text: string): void {
    const f = this.virtual(path);
    const cur = this.files.get(f);
    if (cur?.text === text) return;
    this.files.set(f, { text, version: (cur?.version ?? 0) + 1 });
  }

  /** Forgets a script. */
  removeFile(path: string): void {
    this.files.delete(this.virtual(path));
  }

  /** The paths of the scripts the service knows. */
  paths(): string[] {
    return [...this.files.keys()].map((f) => f.slice(PROJECT_ROOT.length));
  }

  /** Syntax and type errors of a script. */
  diagnostics(path: string): TsDiagnostic[] {
    const f = this.virtual(path);
    if (!this.files.has(f)) return [];
    const all = [...this.service.getSyntacticDiagnostics(f), ...this.service.getSemanticDiagnostics(f), ...this.service.getSuggestionDiagnostics(f).filter((d) => d.category === ts.DiagnosticCategory.Warning)];
    const out: TsDiagnostic[] = [];
    for (const d of all) {
      if (d.start === undefined) continue;
      out.push({
        from: d.start,
        to: d.start + Math.max(1, d.length ?? 1),
        severity: d.category === ts.DiagnosticCategory.Error ? "error" : d.category === ts.DiagnosticCategory.Warning ? "warning" : "info",
        message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
        code: d.code,
      });
    }
    return out;
  }

  /** The completions at a position. */
  completions(path: string, pos: number): TsCompletion[] {
    const f = this.virtual(path);
    if (!this.files.has(f)) return [];
    const info = this.service.getCompletionsAtPosition(f, pos, { includeCompletionsForModuleExports: false, includeCompletionsWithInsertText: true });
    if (info === undefined) return [];
    return info.entries.map((e) => ({ label: e.name, type: KIND[e.kind] ?? "text", sort: e.sortText, ...(e.kindModifiers !== undefined && e.kindModifiers !== "" ? { detail: e.kindModifiers.replace(/,/g, " ") } : {}) }));
  }

  /** The definition of the symbol at a position. */
  definition(path: string, pos: number): TsDefinition | null {
    const f = this.virtual(path);
    if (!this.files.has(f)) return null;
    const d = this.service.getDefinitionAndBoundSpan(f, pos)?.definitions?.[0];
    if (d === undefined) return null;
    const editable = d.fileName.startsWith(PROJECT_ROOT);
    return { path: editable ? d.fileName.slice(PROJECT_ROOT.length) : d.fileName, from: d.textSpan.start, to: d.textSpan.start + d.textSpan.length, editable };
  }

  /** Releases the service. */
  dispose(): void {
    this.service.dispose();
  }
}
