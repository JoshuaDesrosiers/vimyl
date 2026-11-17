/**
 * The scenes of the runtime e2e tests. No user scripts (the browser tests need nothing but the player): physics, effects,
 * accessibility, a data-bound bar, and a machine that reads `start_btn.hovered`.
 */

const PALETTE = `palette sweetie {
  .  transparent
  k  #1a1c2c
  s  #333c57
  w  #f4f4f4
  g  #38b764
  r  #b13e53
  y  #ffcd75
}
sprite bar 6x6 palette=sweetie {
  kkkkkk
  kssssk
  ks..sk
  ks..sk
  kssssk
  kkkkkk
}
sprite fill 1x2 palette=sweetie {
  g
  g
}
nineslice bar { top 2 right 2 bottom 2 left 2 fill stretch }
viewmodel Player {
  name: text = "READY"
  hp: number = 72 range 0..100
  score: number = 0
  isHurt: trigger
}
`;

/** Physics, effects, accessibility, a bound bar and a hover machine. */
export const DEMO = `griddle 1
${PALETTE}
artboard Demo 96x64 bg=k label="Demo scene: a box falls, a health bar shows hit points" {
  physics { gravity 0,300  scale 16 }
  camera main {
    Camera { }
    Scanlines { strength: 0.12 }
  }
  rect floor at 0,54 size 96x10 fill=s {
    RigidBody { body: fixed }
    BoxCollider { width: 96  height: 10 }
  }
  rect box at 10,0 size 10x12 fill=w {
    RigidBody { }
    BoxCollider { width: 10  height: 12 }
    HitFlash { }
  }
  rect start_btn at 4,40 size 24x10 fill=r {
    Accessible { role: button  label: "Start" }
  }
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100 {
      DamageTrail { }
      Accessible { role: progressbar  label: "Health" }
    }
  }
  text message at 28,20 "READY" color=y bind Player.name
}
timeline glow 4f fps=4 loop {
  start_btn.x 0:6  2:8
}
timeline ouch 4f fps=8 {
  message.text 0:"OUCH!"
}
machine Demo_Logic {
  initial idle
  state idle { }
  state glow { play glow }
  state low { }
  state hurt { play ouch }
  *    -> hurt on Player.isHurt
  idle -> glow when start_btn.hovered
  glow -> idle when not start_btn.hovered
  idle -> low when Player.hp < 25
  low  -> idle when Player.hp >= 25
  hurt -> idle after end
}
`;

/** The same without any physics component: Rapier must not be requested for it. */
export const PLAIN = `griddle 1
${PALETTE}
artboard Plain 96x64 bg=k label="Plain scene" {
  camera main { Camera { } }
  rect panel at 4,4 size 40x20 fill=s
  nineslice hp_bar: bar at 38,32 size 52x6 {
    progress hp_fill: fill bind Player.hp / 100
  }
}
`;
