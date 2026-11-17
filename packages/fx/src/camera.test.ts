import fc from "fast-check";
import { ScanlinesPass } from "@griddle/render";
import { describe, expect, it } from "vitest";
import { Camera } from "./camera";
import { CameraFollow } from "./camera-follow";
import { CameraShake } from "./camera-shake";
import { renderCameraTargets } from "./camera-target";
import { ReducedMotion } from "./reduced-motion";
import { frames, loadFx, pixelsOf, type Loaded } from "./test-support";

const cam = (s: Loaded) => s.scene.camera;
const px = (s: Loaded, x: number, y: number, w = 96): number => pixelsOf(s)[y * w + x]!;

describe("Camera (R3.1)", () => {
  it("gives the camera node the view size, follows field edits, and registers as the scene camera", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { width: 64  height: 48 } }\n}\n`);
    expect(cam(s).id).toBe("main");
    expect([cam(s).width, cam(s).height]).toEqual([64, 48]);
    expect(s.fx.camera).toBe(cam(s).get(Camera));
    cam(s).get(Camera)!.width = 80;
    frames(s);
    expect(cam(s).width).toBe(80);
  });

  it("the frame is drawn at the camera's view size, cleared to its background color in the current palette", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { width: 40  height: 30  background: s } }\n}\n`);
    frames(s);
    s.renderer.render(s.backend, s.scene, [], 1);
    const out = new Uint32Array(40 * 30);
    s.backend.readNative(out);
    const slate = (): number => s.assets.lutRow(s.fx.color("s".charCodeAt(0)) >> 8)[s.fx.color("s".charCodeAt(0)) & 255]!;
    expect(out.every((p) => p === slate())).toBe(true);
    // A palette change (a preset) recolors the background on the next frame; it is not baked in.
    s.assets.recolor(s.backend, "sweetie", { s: "#ff0000" });
    s.renderer.render(s.backend, s.scene, [], 1);
    s.backend.readNative(out);
    expect(out[0]).toBe(0xff0000ff);
  });

  it("the first camera node is the scene camera; later ones stay as extra cameras", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { } }\n  camera mini { Camera { width: 32  height: 24 } }\n}\n`);
    expect(cam(s).id).toBe("main");
    expect(s.scene.find("mini")).not.toBeNull();
    expect(s.scene.find("mini")!.type).toBe("camera");
    expect(s.fx.cameras.map((c) => c.node.id)).toEqual(["main", "mini"]);
  });

  it("disabling a Camera takes it out of the list", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { } }\n  camera mini { Camera { } }\n}\n`);
    s.scene.find("mini")!.get(Camera)!.enabled = false;
    expect(s.fx.cameras.map((c) => c.node.id)).toEqual(["main"]);
  });
});

describe("extra cameras: render targets (R3.1)", () => {
  const SRC = (mini: string, post = ""): string => `artboard A 96x64 bg=k {
  camera main { Camera { } }
  camera mini ${mini} { Camera { ${post ? "" : ""}} ${post} }
  sprite gem at 10,10
  rect floor at 0,50 size 96x4 fill=w
  text label at 20,30 "HI" color=y
}
`;

  it("a camera at 0,0 with the artboard's size renders exactly what the main view renders", () => {
    const s = loadFx(SRC(""));
    frames(s);
    const [t] = renderCameraTargets(s.fx);
    expect(t!.w).toBe(96);
    expect(t!.pixels).toEqual(pixelsOf(s, []));
  });

  it("scrolls with the camera node's position, has its own size, and clears to its own background", () => {
    const s = loadFx(`artboard A 96x64 bg=k {
  camera main { Camera { } }
  camera mini { Camera { width: 32  height: 24  background: n } }
  rect block at 10,4 size 6x6 fill=w
}
`);
    s.scene.find("mini")!.x = 8; // a camera node has no `at` in .grd; scripts and CameraFollow move it
    s.scene.find("mini")!.y = 2;
    frames(s);
    const [t] = renderCameraTargets(s.fx);
    expect([t!.w, t!.h]).toEqual([32, 24]);
    const at = (x: number, y: number): number => t!.pixels[y * 32 + x]!;
    const rgb = (ch: string): number => s.assets.lutRow(s.fx.color(ch.charCodeAt(0)) >> 8)[s.fx.color(ch.charCodeAt(0)) & 255]!;
    // The block spans world x 10..15, y 4..9: in the view x 2..7, y 2..7.
    expect(at(2, 2)).toBe(rgb("w"));
    expect(at(7, 7)).toBe(rgb("w"));
    expect(at(8, 2)).toBe(rgb("n"));
    expect(at(1, 2)).toBe(rgb("n"));
    expect(at(2, 1)).toBe(rgb("n"));
  });

  it("runs the extra camera's own post effects, in order, on its view", () => {
    const s = loadFx(SRC("", "Scanlines { strength: 0.5 }"));
    frames(s);
    const [t] = renderCameraTargets(s.fx);
    expect(t!.pixels).toEqual(pixelsOf(s, [new ScanlinesPass(0.5)]));
    s.scene.find("mini")!.get(Camera)!.node.components.find((c) => c.__info.name === "Scanlines")!.enabled = false;
    expect(renderCameraTargets(s.fx)[0]!.pixels).toEqual(pixelsOf(s, []));
  });

  it("only extra cameras get a target, and rendering twice gives the same pixels and reuses the buffers", () => {
    const s = loadFx(SRC(""));
    frames(s);
    const out: ReturnType<typeof renderCameraTargets> = [];
    const first = renderCameraTargets(s.fx, out)[0]!.pixels.slice();
    const buffer = out[0]!.pixels;
    expect(renderCameraTargets(s.fx, out)).toBe(out);
    expect(out).toHaveLength(1);
    expect(out[0]!.pixels).toBe(buffer);
    expect(out[0]!.pixels).toEqual(first);
  });

  it("particles and tints show in extra cameras too", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { } }\n  camera mini { Camera { } }\n  sprite gem at 10,10\n}\n`);
    s.fx.setTint(s.scene.find("gem")!.slot, "r".charCodeAt(0));
    frames(s);
    const [t] = renderCameraTargets(s.fx);
    const red = s.assets.lutRow(s.fx.color(114) >> 8)[s.fx.color(114) & 255]!;
    expect(t!.pixels[12 * 96 + 12]).toBe(red);
  });

  it("a target needs assets", () => {
    const s = loadFx(SRC(""));
    s.fx.useAssets(null);
    expect(() => renderCameraTargets(s.fx)).toThrow(/needs the fx state to have assets/);
  });
});

describe("CameraFollow (R3.2)", () => {
  const board = (follow: string, camera = ""): string => `artboard A 96x64 bg=k {
  camera main { Camera { ${camera} }  CameraFollow { target: hero  ${follow} } }
  sprite gem: gem at 0,0 { }
  sprite hero: gem at 48,30
}
`;
  // The hero is a 5x5 sprite, so its center is x+2.5. The view is 96x64: its center is camera + 48, 32.
  const hero = (s: Loaded) => s.scene.find("hero")!;

  it("does not move while the target stays inside the deadzone", () => {
    const s = loadFx(board("deadzone: 10"));
    frames(s);
    expect([cam(s).x, cam(s).y]).toEqual([0, 0]);
    hero(s).x = 48 + 6; // center 56.5: 8.5 right of the view center, inside 10
    frames(s);
    expect(cam(s).x).toBe(0);
  });

  it("moves just far enough to bring the target back to the edge of the deadzone, in whole pixels", () => {
    const s = loadFx(board("deadzone: 10"));
    hero(s).x = 48 + 40; // center 90.5: 42.5 right of the view center
    frames(s);
    // 42.5 - 10 = 32.5 -> rounds to 33 (whole pixels)
    expect(cam(s).x).toBe(33);
    expect(Number.isInteger(cam(s).y)).toBe(true);
    hero(s).y = 30 - 20; // center 12.5: 19.5 above the view center
    frames(s);
    expect(cam(s).y).toBe(-9); // -9.5 rounds up
  });

  it("the view scrolls: the target is drawn at the same place on screen while followed", () => {
    const s = loadFx(board("deadzone: 0"));
    frames(s);
    for (let i = 0; i < 40; i++) {
      hero(s).x += 3;
      frames(s);
    }
    s.renderer.draw(s.scene);
    const d = s.renderer.list.data;
    const lastSprite = (s.renderer.list.count - 1) * 10;
    // The hero is the last drawn sprite; it sits at the view's center, give or take the rounding.
    expect(Math.abs(d[lastSprite]! - 46)).toBeLessThanOrEqual(1);
  });

  it("pixelSnap off follows to fractions; the renderer still draws whole pixels", () => {
    const s = loadFx(board("deadzone: 0", "pixelSnap: false"));
    hero(s).x = 48 + 10.3;
    frames(s);
    expect(cam(s).x).toBeCloseTo(10.3 + 2.5, 4);
    s.renderer.draw(s.scene);
    for (let i = 0; i < s.renderer.list.count; i++) expect(Number.isInteger(s.renderer.list.data[i * 10]!)).toBe(true);
  });

  it("bounds keep the whole view inside the world", () => {
    const s = loadFx(board("deadzone: 0  bounds: [0, 0, 200, 64]"));
    hero(s).x = 500;
    frames(s);
    expect(cam(s).x).toBe(200 - 96);
    hero(s).x = -300;
    frames(s);
    expect(cam(s).x).toBe(0);
    hero(s).y = 900;
    frames(s);
    expect(cam(s).y).toBe(0); // the world is only as tall as the view
  });

  it("a world smaller than the view pins the camera to its top-left corner", () => {
    const s = loadFx(board("deadzone: 0  bounds: [10, 5, 50, 30]"));
    hero(s).x = 300;
    frames(s);
    expect([cam(s).x, cam(s).y]).toEqual([10, 5]);
  });

  it("property: after following, the target is within the deadzone of the view center (when no bound is in the way) and the camera is on whole pixels", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -300, max: 300 })), { minLength: 1, maxLength: 20 }), fc.integer({ min: 0, max: 20 }), (path, dz) => {
        const s = loadFx(board(`deadzone: ${dz}`));
        for (const [x, y] of path) {
          hero(s).x = x;
          hero(s).y = y;
          frames(s);
          const cx = cam(s).x + 48;
          const cy = cam(s).y + 32;
          // Rounding to whole pixels may leave half a pixel over the deadzone.
          expect(Math.abs(x + 2.5 - cx)).toBeLessThanOrEqual(dz + 0.5 + 1e-6);
          expect(Math.abs(y + 2.5 - cy)).toBeLessThanOrEqual(dz + 0.5 + 1e-6);
          expect(Number.isInteger(cam(s).x) && Number.isInteger(cam(s).y)).toBe(true);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("property: with bounds the view never leaves them", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: -600, max: 600 }), fc.integer({ min: -600, max: 600 })), { minLength: 1, maxLength: 15 }), (path) => {
        const s = loadFx(board("deadzone: 4  bounds: [-20, -10, 300, 200]"));
        for (const [x, y] of path) {
          hero(s).x = x;
          hero(s).y = y;
          frames(s);
          expect(cam(s).x).toBeGreaterThanOrEqual(-20);
          expect(cam(s).x + 96).toBeLessThanOrEqual(300);
          expect(cam(s).y).toBeGreaterThanOrEqual(-10);
          expect(cam(s).y + 64).toBeLessThanOrEqual(200);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("an empty target does nothing", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { }  CameraFollow { target: nothing_here } }\n}\n`);
    frames(s, 3);
    expect([cam(s).x, cam(s).y]).toEqual([0, 0]);
    expect(s.scene.diagnostics.some((d) => d.code === "core/unresolved-reference")).toBe(true);
    expect(cam(s).get(CameraFollow)!.target).toBeNull();
  });
});

describe("CameraShake (R3.3)", () => {
  const board = (extra = ""): string => `artboard A 96x64 bg=k {\n  camera main { Camera { }  CameraShake { ${extra} } }\n  rect block at 40,20 size 6x6 fill=w\n}\n`;
  const shake = (s: Loaded): CameraShake => cam(s).get(CameraShake)!;

  it("kick() shakes by whole-pixel offsets that decay linearly to nothing", () => {
    const s = loadFx(board("amplitude: 4  decay: 20"));
    frames(s);
    expect([s.fx.shakeX, s.fx.shakeY]).toEqual([0, 0]);
    shake(s).kick();
    const bound: number[] = [];
    let frame = 0;
    while (shake(s).shaking && frame < 100) {
      frames(s);
      frame++;
      expect(Number.isInteger(s.fx.shakeX) && Number.isInteger(s.fx.shakeY)).toBe(true);
      bound.push(Math.max(Math.abs(s.fx.shakeX), Math.abs(s.fx.shakeY)));
    }
    // 4 px at 20 px/s lasts 0.2 s = 12 frames.
    expect(frame).toBeGreaterThanOrEqual(11);
    expect(frame).toBeLessThanOrEqual(13);
    // Never more than the strength left, which falls every frame.
    bound.forEach((b, i) => expect(b).toBeLessThanOrEqual(Math.round(4 - (20 / 60) * (i + 1)) + 0));
    frames(s);
    expect([s.fx.shakeX, s.fx.shakeY]).toEqual([0, 0]);
  });

  it("the offset moves the picture: the drawn quads shift by the shake", () => {
    const s = loadFx(board("amplitude: 3  decay: 1"));
    frames(s);
    s.renderer.draw(s.scene);
    expect([s.renderer.list.data[0], s.renderer.list.data[1]]).toEqual([40, 20]);
    shake(s).kick(3);
    for (let i = 0; i < 5; i++) {
      frames(s);
      s.renderer.draw(s.scene);
      expect([s.renderer.list.data[0], s.renderer.list.data[1]]).toEqual([40 + s.fx.shakeX, 20 + s.fx.shakeY]);
    }
  });

  it("kick(strength) uses the strength given; a weaker kick does not cut a stronger shake short", () => {
    const s = loadFx(board("amplitude: 1  decay: 6"));
    shake(s).kick(6);
    shake(s).kick(1);
    frames(s, 30);
    expect(shake(s).shaking).toBe(true); // 6 px at 6 px/s lasts 1 s
    frames(s, 40);
    expect(shake(s).shaking).toBe(false);
  });

  it("does nothing under reduced motion, unless respectReducedMotion is off", () => {
    const s = loadFx(board());
    s.fx.motion = new ReducedMotion(null);
    s.fx.motion.setting = "on";
    shake(s).kick();
    for (let i = 0; i < 10; i++) {
      frames(s);
      expect([s.fx.shakeX, s.fx.shakeY]).toEqual([0, 0]);
    }
    shake(s).respectReducedMotion = false;
    shake(s).kick();
    let moved = false;
    for (let i = 0; i < 10; i++) {
      frames(s);
      if (s.fx.shakeX !== 0 || s.fx.shakeY !== 0) moved = true;
    }
    expect(moved).toBe(true);
  });

  it("turning on reduced motion mid-shake stops it at once", () => {
    const s = loadFx(board("amplitude: 4  decay: 1"));
    shake(s).kick();
    frames(s, 2);
    s.fx.motion = new ReducedMotion(null);
    s.fx.motion.setting = "on";
    frames(s);
    expect([s.fx.shakeX, s.fx.shakeY]).toEqual([0, 0]);
    expect(shake(s).shaking).toBe(false);
  });

  it("disabling the component clears the offset", () => {
    const s = loadFx(board("amplitude: 4  decay: 1"));
    shake(s).kick();
    frames(s);
    shake(s).enabled = false;
    expect([s.fx.shakeX, s.fx.shakeY]).toEqual([0, 0]);
  });

  it("property: the offset never exceeds the amplitude", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 12 }), fc.double({ min: 0, max: 30, noNaN: true }), fc.array(fc.integer({ min: 0, max: 20 }), { maxLength: 8 }), (amp, decay, gaps) => {
        const s = loadFx(board(`amplitude: ${amp}  decay: ${decay}`));
        for (const gap of gaps) {
          shake(s).kick();
          for (let i = 0; i < gap; i++) {
            frames(s);
            expect(Math.abs(s.fx.shakeX)).toBeLessThanOrEqual(amp);
            expect(Math.abs(s.fx.shakeY)).toBeLessThanOrEqual(amp);
          }
        }
      }),
      { numRuns: 40 },
    );
  });

  it("a shake on an extra camera does not shake the scene", () => {
    const s = loadFx(`artboard A 96x64 bg=k {\n  camera main { Camera { } }\n  camera mini { Camera { }  CameraShake { } }\n}\n`);
    s.scene.find("mini")!.get(CameraShake)!.kick();
    frames(s, 3);
    expect([s.fx.shakeX, s.fx.shakeY]).toEqual([0, 0]);
  });
});

void px;

