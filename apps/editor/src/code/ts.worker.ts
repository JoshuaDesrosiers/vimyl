/**
 * The TypeScript worker: the language service of Code mode (diagnostics, completions, go to definition) with the engine's
 * types, off the main thread. TypeScript's own libs and the packages' declaration files are part of this chunk, which loads when
 * Code mode is first opened.
 */
import { serve } from "./rpc";
import { ScriptService } from "./ts/ts-service";
import { TYPINGS } from "./ts/typings.generated";

const raw = import.meta.glob("/node_modules/typescript/lib/lib.{es,decorators}*.d.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const libs: Record<string, string> = {};
for (const [path, text] of Object.entries(raw)) libs[path.slice(path.lastIndexOf("/") + 1)] = text;

const service = new ScriptService({ libs, typings: TYPINGS });

serve(self as unknown as Parameters<typeof serve>[0], (m) => {
  switch (m.op) {
    case "set":
      for (const [path, text] of m.files as [string, string][]) service.setFile(path, text);
      for (const path of (m.remove as string[] | undefined) ?? []) service.removeFile(path);
      return true;
    case "diagnostics":
      return service.diagnostics(m.path as string);
    case "completions":
      return service.completions(m.path as string, m.pos as number);
    case "definition":
      return service.definition(m.path as string, m.pos as number);
    default:
      return null;
  }
});
