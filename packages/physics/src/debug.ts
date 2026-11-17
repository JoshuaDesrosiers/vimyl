/**
 * Debug render: the outlines of every active collider and joint, as line buffers in artboard
 * pixels, for the editor's collider overlay (R6.1).
 *
 * Solid colliders go in `solid`, sensors in `dashed`: the editor draws both in white and dashes
 * the second. Each buffer holds `x1, y1, x2, y2` per segment. The buffers are reused between
 * calls (they grow only when a scene needs more room), so calling it every frame does not allocate.
 */
import type { ColliderBase } from "./collider-base";
import type { PhysicsPart } from "./parts";
import type { PhysicsWorld } from "./world";

/**
 * Line buffers filled by {@link debugRender}. Read `solid[0 .. solidLength)` and `dashed[0 .. dashedLength)`.
 *
 * @example
 * const lines = new DebugLines();
 * debugRender(world, lines);
 * for (let i = 0; i < lines.solidLength; i += 4) drawLine(lines.solid[i], lines.solid[i + 1], lines.solid[i + 2], lines.solid[i + 3]);
 */
export class DebugLines {
  solid = new Float32Array(512);
  solidLength = 0;
  dashed = new Float32Array(128);
  dashedLength = 0;

  /** Empties both buffers (their memory stays). */
  clear(): void {
    this.solidLength = this.dashedLength = 0;
  }

  /** Adds one segment to the solid or the dashed buffer. */
  segment(x1: number, y1: number, x2: number, y2: number, dashed: boolean): void {
    if (dashed) {
      if (this.dashedLength + 4 > this.dashed.length) this.dashed = grow(this.dashed);
      const d = this.dashed;
      const i = this.dashedLength;
      d[i] = x1;
      d[i + 1] = y1;
      d[i + 2] = x2;
      d[i + 3] = y2;
      this.dashedLength = i + 4;
    } else {
      if (this.solidLength + 4 > this.solid.length) this.solid = grow(this.solid);
      const d = this.solid;
      const i = this.solidLength;
      d[i] = x1;
      d[i + 1] = y1;
      d[i + 2] = x2;
      d[i + 3] = y2;
      this.solidLength = i + 4;
    }
  }
}

function grow(a: Float32Array): Float32Array {
  const b = new Float32Array(a.length * 2);
  b.set(a);
  return b;
}

/** Segments of a full circle outline: enough that it looks round at its radius. */
function circleSegments(r: number): number {
  return Math.max(8, Math.min(32, Math.ceil(r * 1.5)));
}

/** Traces an arc of `r` around `(cx, cy)` from angle `a0` to `a1` (in the body's rotation), as segments. */
function arc(out: DebugLines, cx: number, cy: number, r: number, a0: number, a1: number, rot: number, dashed: boolean): void {
  const n = Math.max(2, Math.ceil((circleSegments(r) * Math.abs(a1 - a0)) / (2 * Math.PI)));
  let px = cx + r * Math.cos(a0 + rot);
  let py = cy + r * Math.sin(a0 + rot);
  for (let i = 1; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n + rot;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    out.segment(px, py, x, y, dashed);
    px = x;
    py = y;
  }
}

function trace(out: DebugLines, c: ColliderBase, w: PhysicsWorld): void {
  const col = c.__col;
  if (col === null) return;
  const s = w.settings.scale;
  col.translation(w.tv);
  const cx = w.tv.x * s;
  const cy = w.tv.y * s;
  const rot = col.rotation();
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const dashed = c.sensor;
  if (c.__kind === 1) {
    arc(out, cx, cy, c.__dim(0), 0, 2 * Math.PI, 0, dashed);
    return;
  }
  const hw = c.__dim(0) / 2;
  const hh = c.__dim(1) / 2;
  if (c.__kind === 0) {
    const xs = [-hw, hw, hw, -hw];
    const ys = [-hh, -hh, hh, hh];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) & 3;
      out.segment(
        cx + xs[i]! * cos - ys[i]! * sin,
        cy + xs[i]! * sin + ys[i]! * cos,
        cx + xs[j]! * cos - ys[j]! * sin,
        cy + xs[j]! * sin + ys[j]! * cos,
        dashed,
      );
    }
    return;
  }
  // Capsule: two half circles joined by two straight sides. A box wider than it is tall gets a circle that fits its height.
  const r = Math.min(hw, hh);
  const half = Math.max(0, hh - r);
  const tx = -sin * half;
  const ty = cos * half;
  arc(out, cx + tx, cy + ty, r, 0, Math.PI, rot, dashed);
  arc(out, cx - tx, cy - ty, r, Math.PI, 2 * Math.PI, rot, dashed);
  out.segment(cx + tx + r * cos, cy + ty + r * sin, cx - tx + r * cos, cy - ty + r * sin, dashed);
  out.segment(cx + tx - r * cos, cy + ty - r * sin, cx - tx - r * cos, cy - ty - r * sin, dashed);
}

/** Joints are drawn as a line between their two anchor points. */
function traceJoint(out: DebugLines, j: PhysicsPart & { target: { worldX: number; worldY: number } | null; anchorX: number; anchorY: number; targetAnchorX: number; targetAnchorY: number }): void {
  const n = j.node;
  const t = j.target ?? n;
  out.segment(n.worldX + j.anchorX, n.worldY + j.anchorY, t.worldX + j.targetAnchorX, t.worldY + j.targetAnchorY, false);
}

/**
 * Fills `out` with the outlines of everything active in the world. Solid colliders go in `out.solid`,
 * sensors in `out.dashed`, joints in `out.solid`. Returns `out`.
 *
 * @example
 * const lines = debugRender(world, new DebugLines());
 */
export function debugRender(world: PhysicsWorld, out: DebugLines = new DebugLines()): DebugLines {
  out.clear();
  const cs = world.colliders.items;
  for (let i = 0; i < cs.length; i++) trace(out, cs[i]!, world);
  const js = world.joints.items;
  for (let i = 0; i < js.length; i++) traceJoint(out, js[i] as Parameters<typeof traceJoint>[1]);
  return out;
}
