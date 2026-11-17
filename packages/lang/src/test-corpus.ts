/**
 * TEST-ONLY generator for large, realistic `.grd` files used by the parse benchmark and
 * the performance guard test. Output is deterministic and valid: it parses with zero
 * diagnostics and validates against the built-in schemas.
 */

/** Builds a valid `.grd` source of at least `minBytes` characters. */
export function generateGrd(minBytes: number): string {
  const parts: string[] = [];
  let size = 0;
  const push = (s: string): void => {
    parts.push(s);
    size += s.length;
  };

  push("griddle 1\n\n// Generated benchmark file.\n");
  push(
    "palette bench {\n  . transparent\n  k #1a1c2c\n  s #333c57\n  n #29366f\n  p #5d275d\n  w #f4f4f4\n  g #38b764\n  r #b13e53\n  y #ffcd75\n  c #73eff7\n}\n\n",
  );
  push("viewmodel Player {\n  name: text = \"BOO!\"\n  hp: number = 72 range 0..100\n  score: number = 120\n  isHurt: trigger\n}\n\n");

  const chars = ".kswgryc";
  const spriteRow = (w: number, seed: number): string => {
    let row = "";
    for (let x = 0; x < w; x++) row += chars.charAt((seed * 7 + x * 3 + (x >> 1)) % chars.length);
    return row;
  };

  // Sprites: about 45% of the file.
  let i = 0;
  const spriteBudget = Math.floor(minBytes * 0.45);
  while (size < spriteBudget) {
    const w = 16;
    const h = 16;
    let s = `sprite sprite_${i} ${w}x${h} palette=bench fps=${4 + (i % 8)} {\n`;
    for (let f = 0; f < 2; f++) {
      if (f > 0) s += "  ---\n";
      for (let y = 0; y < h; y++) s += `  ${spriteRow(w, i + y + f)}\n`;
    }
    s += "}\n\n";
    push(s);
    i++;
  }
  const sprites = i;

  // Prefabs with components: about 20%.
  const prefabBudget = Math.floor(minBytes * 0.65);
  let p = 0;
  while (size < prefabBudget) {
    push(
      `prefab Item${p}: sprite_${p % sprites} {\n  // spawned item ${p}\n  RigidBody { body: kinematic  gravityScale: 0.5 }\n  BoxCollider { width: ${4 + (p % 9)}  height: ${4 + (p % 5)}  sensor: true }\n  ParticleBurst { count: ${6 + (p % 10)}  speed: 40.5 }\n  Lifetime { seconds: ${2 + (p % 4)} }\n  SineMotion { }\n}\n\n`,
    );
    p++;
  }

  // Artboards with node trees: about 20%.
  const artBudget = Math.floor(minBytes * 0.85);
  let a = 0;
  while (size < artBudget) {
    let s = `artboard Board${a} 96x64 bg=k {\n  camera main {\n    Camera { }\n    Scanlines { strength: 0.18 }\n  }\n`;
    for (let n = 0; n < 40; n++) {
      s += `  sprite sprite_${(a * 40 + n) % sprites} at ${n * 2},${(n * 3) % 60} {\n    RigidBody { }\n    BoxCollider { width: 10  height: 11  offsetX: 1 }\n  }\n`;
      if (n % 5 === 0) s += `  text label_${a}_${n} at ${n},${n % 60} "HP" color=y bind "SCORE {Player.score} / {Player.hp}"\n`;
      if (n % 7 === 0) s += `  progress bar_${a}_${n}: sprite_${n % sprites} bind Player.hp / 100 * (1 - Player.score / 1000)\n`;
    }
    s += "}\n\n";
    push(s);
    a++;
  }

  // Timelines and machines: the rest.
  let t = 0;
  while (size < minBytes) {
    push(
      `timeline anim_${t} 16f fps=8 loop {\n  sprite_${t % sprites}.frame  0:0  4:1  8:0  12:1\n  sprite_${t % sprites}.x      0:0  8:1\n}\n\n`,
    );
    push(
      `machine Logic${t} {\n  initial idle\n  state idle { play anim_${t} }\n  state low  { play anim_${t} }\n\n  *    -> low on Player.isHurt\n  idle -> low when Player.hp < 25 and not (Player.score > 5)\n  low  -> idle after 500ms\n}\n\n`,
    );
    t++;
  }
  return parts.join("");
}
