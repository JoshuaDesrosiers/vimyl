/**
 * TEST-ONLY golden scenes of the fx components. Each is a `.grd` source plus the steps that bring it to the frame that
 * is compared: Node (`golden.test.ts`, the CPU path) and the browsers (`e2e/fx.spec.ts`, WebGL2 against Canvas2D) run
 * the same steps, so the hashes in `test/golden/expected.json` cover both. No Node APIs here, so a browser bundle can use it.
 */
import type { Scene } from "@griddle/core";
import { CameraShake } from "./camera-shake";
import { HitFlash } from "./hit-flash";
import { ParticleBurst } from "./particle-burst";
import type { FxState } from "./state";

const PALETTES = `palette sweetie {
  .  transparent
  k  #1a1c2c
  s  #333c57
  n  #29366f
  p  #5d275d
  w  #f4f4f4
  g  #38b764
  r  #b13e53
  y  #ffcd75
  c  #73eff7
}
palette dusk {
  .  transparent
  a  #2b1b3d
  b  #6b3f7a
  d  #c4789a
  e  #ffe0a3
}
sprite ghost 12x12 palette=sweetie {
  ....kkkk....
  ..kkwwwwkk..
  .kwwwwwwwwk.
  .kwwkwwkwwk.
  .kwwkwwkwwk.
  kwrwwwwwwrwk
  kwwwwkkwwwwk
  kwwwwwwwwwwk
  kwwwwwwwwwwk
  kwwwwwwwwwwk
  kwk.kwwk.kwk
  .k...kk...k.
}
sprite gem 5x5 palette=sweetie {
  ..y..
  .yyy.
  yywyy
  .yyy.
  ..y..
}
sprite moth 7x5 palette=dusk {
  a.....a
  ab.d.ba
  abdedba
  .ab.ba.
  ..a.a..
}
sprite bar 8x6 palette=sweetie {
  kkkkkkkk
  kwwwwwwk
  kw....wk
  kw....wk
  kwwwwwwk
  kkkkkkkk
}
sprite fill 1x2 palette=sweetie {
  g
  g
}
nineslice bar { top 2 right 2 bottom 2 left 2 fill stretch }
`;

/** What a scene's steps need. */
export interface SceneHandle {
  scene: Scene;
  fx: FxState;
}

/** One golden scene. */
export interface FxScene {
  /** The whole `.grd` file. */
  source: string;
  /** Plays the effects and advances the scene to the compared frame. */
  setup(s: SceneHandle): void;
}

const frames = (s: SceneHandle, n: number): void => {
  for (let i = 0; i < n; i++) s.scene.advance(1 / 60);
};

/** The scenes, by name. */
export const FX_SCENES: Record<string, FxScene> = {
  /** A hit flash, a burst of particles and a damage trail, mid-effect. */
  effects: {
    source: `griddle 1
${PALETTES}viewmodel Player { hp: number = 100 range 0..100 }
artboard Effects 96x64 bg=k {
  camera main { Camera { } }
  rect floor at 0,54 size 96x10 fill=s
  sprite ghost at 10,42 { HitFlash { color: r  frames: 8 } }
  sprite gem at 60,30 { ParticleBurst { count: 40  color: y  speed: 50  life: 1 } }
  nineslice hp_bar: bar at 38,8 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 { DamageTrail { color: r  hold: 400  rate: 30 } }
  }
}
`,
    setup(s) {
      s.fx.rng.seed(1234);
      frames(s, 2);
      s.scene.viewModels.get("Player")!.data.hp = 40;
      frames(s, 4);
      s.scene.find("ghost")!.get(HitFlash)!.play();
      s.scene.find("gem")!.get(ParticleBurst)!.play();
      frames(s, 9);
    },
  },

  /** The four post effects in one stack, in component order. */
  "post-stack": {
    source: `griddle 1
${PALETTES}artboard PostFx 96x64 bg=k {
  camera main {
    Camera { }
    Outline { color: p }
    Scanlines { strength: 0.3 }
    DitherVignette { radius: 0.85  softness: 0.5 }
    PaletteLock { palette: dusk }
  }
  rect floor at 0,52 size 96x12 fill=s
  sprite ghost at 10,38
  sprite gem at 40,30
  sprite moth at 60,12
  text label at 34,50 "POST" color=y
}
`,
    setup(s) {
      frames(s, 2);
    },
  },

  /** A camera that follows a node, bounded, with a shake in progress. */
  "follow-shake": {
    source: `griddle 1
${PALETTES}artboard Follow 96x64 bg=n {
  camera main {
    Camera { background: n }
    CameraFollow { target: ghost  deadzone: 6  bounds: [0, 0, 200, 64] }
    CameraShake { amplitude: 3  decay: 12 }
    Scanlines { strength: 0.15 }
  }
  rect floor at 0,54 size 200x10 fill=s
  rect pillar_a at 20,30 size 4x24 fill=p
  rect pillar_b at 120,20 size 4x34 fill=p
  rect pillar_c at 180,26 size 4x28 fill=p
  sprite ghost at 20,42
  sprite gem at 150,40
}
`,
    setup(s) {
      s.fx.rng.seed(99);
      frames(s, 2);
      const ghost = s.scene.find("ghost")!;
      for (let i = 0; i < 30; i++) {
        ghost.x += 3;
        s.scene.advance(1 / 60);
      }
      s.scene.camera.get(CameraShake)!.kick();
      frames(s, 3);
    },
  },
};

/** Names of the scenes, sorted. */
export const FX_SCENE_NAMES = Object.keys(FX_SCENES).sort();

