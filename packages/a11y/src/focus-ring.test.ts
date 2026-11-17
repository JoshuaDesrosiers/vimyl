/** The focus ring (R2.2): drawn after post-processing, 2 px, a palette color chosen for contrast. */
import { describe, expect, it } from "vitest";
import { alpha } from "@griddle/render";
import { fakeWebGL2 } from "../../render/src/test-fakes";
import { contrastRatio } from "./contrast";
import { FocusRingBackend, RING_RECHECK_MS, RING_WIDTH } from "./focus-ring";
import { attachA11y } from "./a11y";
import { computeLayout } from "@griddle/render";
import { loadA11y, type FakeElement, type Loaded } from "./test-support";

const BODY = `artboard A 96x64 bg=k {
  camera main { Camera { }  Scanlines { strength: 1 } }
  rect jump_btn at 4,50 size 20x10 fill=s { Accessible { role: button  label: "Jump" } }
  rect edge_btn at 0,0 size 10x10 fill=w { Accessible { role: button  label: "Edge" } }
  rect light_btn at 40,20 size 20x10 fill=w { Accessible { role: button  label: "Light" } }
}`;

const button = (t: Loaded, id: string): FakeElement => t.a11y.mirror.elementOf(t.scene.find(id)!) as FakeElement;

function frame(t: Loaded, backend = t.a11y.backend): Uint32Array {
  t.scene.advance(1 / 60);
  t.a11y.update();
  t.renderer.render(backend, t.scene, t.fx.passes(), 1);
  const px = new Uint32Array(96 * 64);
  t.backend.readNative(px);
  return px;
}

const at = (px: Uint32Array, x: number, y: number): number => px[y * 96 + x]!;

function setup(): Loaded {
  const t = loadA11y(BODY);
  t.advance(2);
  return t;
}

describe("drawing", () => {
  it("nothing is drawn while nothing has focus", () => {
    const t = setup();
    frame(t);
    expect(t.a11y.ring.list.count).toBe(0);
    expect(t.a11y.ring.picks).toBe(0);
  });

  it("a keyboard-focused node gets a 2 px ring just outside its rectangle, in one color from the palette", () => {
    const t = setup();
    button(t, "jump_btn").focus();
    const px = frame(t);
    const c = t.a11y.ring.color;
    const color = t.assets.lutRow(c >> 8)[c & 255]!;
    expect(alpha(color)).toBe(255);
    // rect is 4,50 20x10: the ring covers x 2..25, y 48..61 minus the inside.
    for (const [x, y] of [[2, 48], [3, 48], [25, 48], [2, 61], [25, 61], [2, 55], [3, 55], [24, 55], [25, 55], [10, 48], [10, 49], [10, 60], [10, 61]] as const) expect(at(px, x, y), `${x},${y}`).toBe(color);
    for (const [x, y] of [[1, 48], [2, 47], [4, 50], [10, 55], [26, 55], [10, 62]] as const) expect(at(px, x, y), `${x},${y}`).not.toBe(color);
    expect(t.a11y.ring.list.count).toBe(4);
    expect(RING_WIDTH).toBe(2);
  });

  it("it is drawn after post-processing: the scanlines do not touch it", () => {
    const t = setup();
    expect(t.fx.passes().map((p) => p.name)).toEqual(["Scanlines"]);
    const plain = frame(t, t.backend as unknown as FocusRingBackend);
    button(t, "jump_btn").focus();
    const ringed = frame(t);
    const c = t.a11y.ring.color;
    const color = t.assets.lutRow(c >> 8)[c & 255]!;
    // Without the ring, the pixels where it goes are scanline-processed (some rows darker); with it, all are exactly the palette color.
    const cells = [[2, 48], [3, 49], [10, 48], [10, 49], [2, 60], [3, 61]] as const;
    expect(cells.map(([x, y]) => at(plain, x, y))).not.toEqual(cells.map(() => color));
    expect(cells.every(([x, y]) => at(ringed, x, y) === color)).toBe(true);
  });

  it("the ring is the node's rectangle, so it moves with the camera", () => {
    const t = setup();
    button(t, "jump_btn").focus();
    frame(t);
    t.scene.camera.x = 3;
    const px = frame(t);
    const c = t.a11y.ring.color;
    const color = t.assets.lutRow(c >> 8)[c & 255]!;
    // The node is now at x = 1..20, so the ring spans x 0..22 (clamped on the left) and its right bar is x 21..22.
    expect([at(px, 0, 48), at(px, 21, 55), at(px, 22, 55), at(px, 10, 49)]).toEqual([color, color, color, color]);
    expect([at(px, 23, 55), at(px, 25, 55)]).not.toContain(color);
  });

  it("at the edge of the frame the ring moves onto the frame's edge so it is always seen", () => {
    const t = setup();
    button(t, "edge_btn").focus();
    const px = frame(t);
    const c = t.a11y.ring.color;
    const color = t.assets.lutRow(c >> 8)[c & 255]!;
    expect([at(px, 0, 0), at(px, 11, 0), at(px, 0, 11), at(px, 11, 11), at(px, 5, 1)]).toEqual([color, color, color, color, color]);
    expect(at(px, 5, 5)).not.toBe(color);
  });

  it("focus that came from a pointer shows no ring; keyboard focus does", () => {
    const t = setup();
    button(t, "jump_btn").fire("pointerdown", { button: 0 });
    button(t, "jump_btn").focus();
    frame(t);
    expect(t.a11y.ring.list.count).toBe(0);
    button(t, "jump_btn").fire("pointerup", { button: 0 });
    button(t, "light_btn").focus();
    frame(t);
    expect(t.a11y.ring.list.count).toBe(4);
  });

  it("an inactive, invisible or zero-size node has no ring", () => {
    const t = setup();
    button(t, "jump_btn").focus();
    t.scene.find("jump_btn")!.visible = false;
    frame(t);
    expect(t.a11y.ring.list.count).toBe(0);
    t.scene.find("jump_btn")!.visible = true;
    t.scene.find("jump_btn")!.width = 0;
    frame(t);
    expect(t.a11y.ring.list.count).toBe(0);
  });

  it("blur removes it", () => {
    const t = setup();
    button(t, "jump_btn").focus();
    frame(t);
    expect(t.a11y.ring.list.count).toBe(4);
    button(t, "jump_btn").fire("blur");
    frame(t);
    expect(t.a11y.ring.list.count).toBe(0);
  });
});

describe("color", () => {
  /** What the choice should be: the palette entry whose worst contrast against the two colors around the button is best. */
  function best(t: Loaded, around: number[]): number {
    const row = t.assets.lutRow(0);
    let bestIndex = -1;
    let bestScore = -1;
    const seen = new Set<number>();
    for (let i = 1; i < row.length; i++) {
      const c = row[i]!;
      if (alpha(c) < 128 || seen.has(c)) continue;
      seen.add(c);
      const score = Math.min(...around.map((a) => contrastRatio(c, a)));
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
    return bestIndex;
  }

  it("is the palette color with the best worst-case contrast against the pixels the ring touches", () => {
    const t = setup();
    const row = t.assets.lutRow(0);
    const index = (ch: string): number => t.assets.colorOf(ch.charCodeAt(0)) & 255;
    button(t, "jump_btn").focus();
    frame(t);
    // Around the dark button: its own fill `s` inside, the background `k` outside (scanline-darkened rows are darker `k`/`s`; the best answer is the same light color).
    const pick = t.a11y.ring.color & 255;
    const around = [row[index("s")]!, row[index("k")]!];
    expect(contrastRatio(row[pick]!, row[index("k")]!)).toBeGreaterThan(4.5);
    expect(row[pick]).toBe(row[best(t, around)]);
  });

  it("on a light button it picks a dark color", () => {
    const t = setup();
    button(t, "light_btn").focus();
    frame(t);
    const c = t.assets.lutRow(0)[t.a11y.ring.color & 255]!;
    expect(contrastRatio(c, t.assets.lutRow(0)[t.assets.colorOf("w".charCodeAt(0)) & 255]!)).toBeGreaterThan(4.5);
  });

  it("is chosen again when focus moves, when the palette changes, and every 500 ms; not every frame", () => {
    const t = setup();
    button(t, "jump_btn").focus();
    for (let i = 0; i < 20; i++) frame(t);
    expect(t.a11y.ring.picks).toBe(1);
    for (let i = 0; i < Math.ceil((RING_RECHECK_MS / 1000) * 60) + 2; i++) frame(t);
    expect(t.a11y.ring.picks).toBe(2);
    button(t, "light_btn").focus();
    frame(t);
    expect(t.a11y.ring.picks).toBe(3);
    t.a11y.settings.highContrast = true;
    frame(t);
    expect(t.a11y.ring.picks).toBe(4);
  });

  it("the color never changes faster than twice a second (it would flicker against the flash rule)", () => {
    const t = setup();
    button(t, "jump_btn").focus();
    let changes = 0;
    let last = -1;
    for (let i = 0; i < 300; i++) {
      frame(t);
      if (t.a11y.ring.color !== last) {
        last = t.a11y.ring.color;
        changes++;
      }
    }
    expect(changes).toBeLessThanOrEqual(3);
  });
});

describe("FocusRingBackend", () => {
  it("is the backend it wraps: kind, canvas and state are forwarded", () => {
    const t = setup();
    expect(t.a11y.backend.kind).toBe(t.backend.kind);
    expect(t.a11y.backend.canvas).toBe(t.backend.canvas);
    expect(t.a11y.backend.contextLost).toBe(false);
    expect(t.a11y.backend.diagnostics).toBe(t.backend.diagnostics);
    expect(t.a11y.backend.inner).toBe(t.backend);
  });

  it("on WebGL2 the ring is exactly one more draw call", () => {
    const t = loadA11y(BODY);
    const gl = fakeWebGL2();
    gl.gl.recording = false;
    t.assets.upload(gl.backend);
    const a11y = attachA11y({ scene: t.scene, assets: t.assets, backend: gl.backend, canvas: t.canvas, renderer: t.renderer, gameId: "gl", document: t.doc, page: null, storage: null });
    a11y.setLayout(computeLayout(480, 320, 1, 96, 64), 1);
    t.scene.advance(1 / 60);
    a11y.update();
    const count = (): number => gl.gl.counts.drawArraysInstanced ?? 0;
    const before = count();
    t.renderer.render(a11y.backend, t.scene, [], 5);
    expect(count() - before).toBe(1);
    (a11y.mirror.elementOf(t.scene.find("jump_btn")!) as FakeElement).focus();
    const mid = count();
    t.renderer.render(a11y.backend, t.scene, [], 5);
    expect(count() - mid).toBe(2);
    a11y.dispose();
  });
});
