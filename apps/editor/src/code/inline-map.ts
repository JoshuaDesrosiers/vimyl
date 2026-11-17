/**
 * The source map a module carries inline (esbuild writes `//# sourceMappingURL=data:application/json;base64,...` at its end).
 */
import type { SourceMapJson } from "@griddle/core";

/** The `data:` URL map of a compiled module, or `null` when it has none or it is damaged. Never throws. */
export function inlineSourceMap(code: string): SourceMapJson | null {
  const m = /\/\/# sourceMappingURL=data:application\/json;(?:charset=[^;]+;)?base64,([A-Za-z0-9+/=]+)\s*$/.exec(code);
  if (m === null) return null;
  try {
    const bin = atob(m[1]!);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = JSON.parse(new TextDecoder().decode(bytes)) as SourceMapJson;
    return typeof json.mappings === "string" && Array.isArray(json.sources) ? json : null;
  } catch {
    return null;
  }
}
