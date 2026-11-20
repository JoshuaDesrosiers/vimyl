/** A point as `[x, y]`. */
export type Pt = readonly [number, number];

/** Ramer-Douglas-Peucker: drops points closer than `eps` to the line between the ends. */
export function rdp(pts: readonly Pt[], eps: number): Pt[] {
  if (pts.length < 3) return [...pts];
  const a = pts[0] as Pt;
  const b = pts[pts.length - 1] as Pt;
  let md = 0;
  let mi = 0;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i] as Pt;
    const d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / L;
    if (d > md) {
      md = d;
      mi = i;
    }
  }
  if (md > eps) {
    const l = rdp(pts.slice(0, mi + 1), eps);
    const r = rdp(pts.slice(mi), eps);
    return l.slice(0, -1).concat(r);
  }
  return [a, b];
}

const f1 = (n: number): number => Math.round(n * 10) / 10;

/** Path data through the points: quadratic curves through the points, ending at midpoints, then a line to the last point. */
export function smoothD(p: readonly Pt[]): string {
  const first = p[0];
  const last = p[p.length - 1];
  if (!first || !last) return "";
  if (p.length < 3) return `M${f1(first[0])} ${f1(first[1])} L${f1(last[0])} ${f1(last[1])}`;
  let d = `M${f1(first[0])} ${f1(first[1])}`;
  for (let i = 1; i < p.length - 1; i++) {
    const c = p[i] as Pt;
    const n = p[i + 1] as Pt;
    d += ` Q${f1(c[0])} ${f1(c[1])} ${f1((c[0] + n[0]) / 2)} ${f1((c[1] + n[1]) / 2)}`;
  }
  return d + ` L${f1(last[0])} ${f1(last[1])}`;
}

/** A freehand stroke turned into a path, plus the box it occupies in the points' own coordinates. */
export interface Stroke {
  /** Path data, relative to the box's top-left corner. */
  d: string;
  /** View box, `0 0 w h`. */
  vb: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Turns a freehand stroke into a path, as the reference drawing tool does.
 * The points are moved into their padded bounding box (4px of padding, at least 12 wide and high),
 * simplified with `rdp` (1.2px) and smoothed with `smoothD`. Returns null for a stroke of fewer than 3 points.
 * The box position (`x`, `y`) and size are returned so the studio can place a node with `at-x,y w-[w] h-[h]`.
 */
export function pathFromPoints(points: readonly Pt[], opts: { pad?: number; eps?: number } = {}): Stroke | null {
  if (points.length < 3) return null;
  const pad = opts.pad ?? 4;
  const eps = opts.eps ?? 1.2;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(12, Math.max(...xs) - x0 + pad);
  const h = Math.max(12, Math.max(...ys) - y0 + pad);
  const local = rdp(points.map((p): Pt => [p[0] - x0, p[1] - y0]), eps);
  return { d: smoothD(local), vb: `0 0 ${Math.round(w)} ${Math.round(h)}`, x: x0, y: y0, w, h };
}
