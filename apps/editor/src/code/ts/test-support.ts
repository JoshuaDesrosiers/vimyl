/** TEST-ONLY: TypeScript's own libs read from the package, the way the worker gets them from the bundle, with the engine typings. */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { ServiceFiles } from "./ts-service";
import { TYPINGS } from "./typings.generated";

export function nodeLibs(): Record<string, string> {
  const dir = join(dirname(createRequire(import.meta.url).resolve("typescript/package.json")), "lib");
  const out: Record<string, string> = {};
  for (const f of readdirSync(dir)) if (/^lib\.(es|decorators).*\.d\.ts$/.test(f)) out[f] = readFileSync(join(dir, f), "utf8");
  return out;
}

export const FILES: ServiceFiles = { libs: nodeLibs(), typings: TYPINGS };
