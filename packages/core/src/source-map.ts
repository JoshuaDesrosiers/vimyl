/**
 * Source map lookup, so errors thrown in transpiled scripts point at the `.ts` source.
 *
 * esbuild emits standard version 3 maps. This module decodes the `mappings` string once
 * into typed arrays and answers position queries by binary search. `SourceMaps.map(stack)`
 * rewrites every `file:line:col` of an error stack that belongs to a registered module.
 */

/** A version 3 source map as esbuild writes it. */
export interface SourceMapJson {
  version: number;
  sources: readonly string[];
  mappings: string;
  sourceRoot?: string;
}

/** A position in an original source. `line` and `col` are 1-based. */
export interface OriginalPosition {
  source: string;
  line: number;
  col: number;
}

const B64 = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64["ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".charCodeAt(i)] = i;

/**
 * A decoded source map.
 *
 * @example
 * const index = new SourceMapIndex(JSON.parse(mapText));
 * index.find(12, 7); // { source: "PlayerController.ts", line: 9, col: 5 }
 */
export class SourceMapIndex {
  private readonly genLine: Int32Array;
  private readonly genCol: Int32Array;
  private readonly src: Int32Array;
  private readonly srcLine: Int32Array;
  private readonly srcCol: Int32Array;
  private readonly sources: readonly string[];

  constructor(json: SourceMapJson) {
    const root = json.sourceRoot !== undefined && json.sourceRoot !== "" ? json.sourceRoot.replace(/\/?$/, "/") : "";
    this.sources = json.sources.map((s) => root + s);
    const gl: number[] = [];
    const gc: number[] = [];
    const sr: number[] = [];
    const sl: number[] = [];
    const sc: number[] = [];
    const m = json.mappings;
    let line = 0;
    let col = 0;
    let s = 0;
    let l = 0;
    let c = 0;
    let i = 0;
    // Decodes one VLQ value starting at i; advances i.
    const vlq = (): number => {
      let result = 0;
      let shift = 0;
      for (;;) {
        const digit = B64[m.charCodeAt(i++)] ?? -1;
        if (digit < 0) return 0;
        result += (digit & 31) * 2 ** shift;
        shift += 5;
        if ((digit & 32) === 0) break;
      }
      return result % 2 === 1 ? -(result - 1) / 2 : result / 2;
    };
    while (i < m.length) {
      const ch = m.charCodeAt(i);
      if (ch === 59) {
        line++;
        col = 0;
        i++;
        continue;
      }
      if (ch === 44) {
        i++;
        continue;
      }
      col += vlq();
      const next = m.charCodeAt(i);
      if (i >= m.length || next === 44 || next === 59) continue; // segment without a source
      s += vlq();
      l += vlq();
      c += vlq();
      const after = m.charCodeAt(i);
      if (i < m.length && after !== 44 && after !== 59) vlq(); // name index, not needed
      gl.push(line);
      gc.push(col);
      sr.push(s);
      sl.push(l);
      sc.push(c);
    }
    this.genLine = Int32Array.from(gl);
    this.genCol = Int32Array.from(gc);
    this.src = Int32Array.from(sr);
    this.srcLine = Int32Array.from(sl);
    this.srcCol = Int32Array.from(sc);
  }

  /**
   * Finds the original position of a generated position (both 1-based), or `null`.
   */
  find(line: number, col: number): OriginalPosition | null {
    const gl = line - 1;
    const gc = col - 1;
    let lo = 0;
    let hi = this.genLine.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const before = this.genLine[mid]! < gl || (this.genLine[mid]! === gl && this.genCol[mid]! <= gc);
      if (before) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (found < 0 || this.genLine[found] !== gl) return null;
    const source = this.sources[this.src[found]!];
    if (source === undefined) return null;
    return { source, line: this.srcLine[found]! + 1, col: this.srcCol[found]! + 1 };
  }
}

/** What the scene needs from a set of source maps. */
export interface SourceMapLookup {
  /** Rewrites the mapped frames of an error stack. */
  map(stack: string): string;
  /** The first frame of a stack that maps to a source. */
  firstPosition(stack: string): OriginalPosition | null;
}

const FRAME = /([^\s()@]+):(\d+):(\d+)/g;

/**
 * Registered source maps by module URL.
 *
 * @example
 * const maps = new SourceMaps();
 * maps.add("blob:abc", mapJson);
 * maps.map(error.stack); // frames now read "PlayerController.ts:9:5"
 */
export class SourceMaps implements SourceMapLookup {
  private readonly byFile = new Map<string, SourceMapIndex>();

  /** Registers or replaces the map of a module URL. */
  add(file: string, json: SourceMapJson): void {
    this.byFile.set(file, new SourceMapIndex(json));
  }

  /** Forgets a module's map. */
  remove(file: string): void {
    this.byFile.delete(file);
  }

  /** Looks up the original position of a generated one. */
  find(file: string, line: number, col: number): OriginalPosition | null {
    return this.byFile.get(file)?.find(line, col) ?? null;
  }

  /**
   * Rewrites the frames of a stack that belong to a registered module. Other frames stay as they are.
   */
  map(stack: string): string {
    if (this.byFile.size === 0) return stack;
    return stack.replace(FRAME, (whole, file: string, line: string, col: string) => {
      const pos = this.find(file, Number(line), Number(col));
      return pos === null ? whole : `${pos.source}:${pos.line}:${pos.col}`;
    });
  }

  /** The first frame of a stack that maps to a source, or `null`. */
  firstPosition(stack: string): OriginalPosition | null {
    FRAME.lastIndex = 0;
    for (let m = FRAME.exec(stack); m !== null; m = FRAME.exec(stack)) {
      const pos = this.find(m[1]!, Number(m[2]), Number(m[3]));
      if (pos !== null) {
        FRAME.lastIndex = 0;
        return pos;
      }
    }
    return null;
  }
}
