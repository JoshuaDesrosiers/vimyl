/**
 * The schema worker: evaluates compiled scripts in its own realm (never the editor's) and reads their `@field` schemas.
 * It holds the engine, physics and fx modules a script may import. The editor gives each module 500 ms and terminates this
 * worker if it does not answer (`schema-extract.ts`).
 */
import * as engine from "@griddle/core";
import * as fx from "@griddle/fx";
import * as physics from "@griddle/physics";
import { serve } from "./rpc";
import { extractOne, type ExtractRequest } from "./schema-extract";

const shared = { "@griddle/engine": engine, "@griddle/core": engine, "@griddle/physics": physics, "@griddle/fx": fx } as const;

serve(self as unknown as Parameters<typeof serve>[0], (m) => {
  if (m.op === "ping") return true;
  const r = m as unknown as ExtractRequest;
  return extractOne(r.modules, shared, r.path);
});
