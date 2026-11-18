/**
 * The 9x9 one-bit pixel icons of the toolbar. The first thirteen grids (select to play) are the `ICONS` table of
 * `design/mockup.html`, copied cell for cell; the rest (picker, line, marquee, mirror X, mirror Y, frame, stop) are drawn
 * in the same style for the tools the mockup lacks. `#` is a lit pixel, `.` is empty.
 *
 * Icons are data, so they cost no request and no image decoder, and `pixel-icon-path` turns one into a single SVG path.
 */

/** The side of every icon grid, in pixels. */
export const ICON_SIZE = 9;

/** The 9x9 grids. A name is a key of this table. */
const RAW = {
  // From design/mockup.html.
  select: "#........" + "##......." + "#.#......" + "#..#....." + "#...#...." + "#....#..." + "#..###..." + "#.#.#...." + "##...#...",
  board: "..#...#.." + "#########" + "..#...#.." + "..#...#.." + "..#...#.." + "..#...#.." + "..#...#.." + "#########" + "..#...#..",
  pencil: "......##." + ".....#..#" + "....#..#." + "...#..#.." + "..#..#..." + ".#..#...." + "#..#....." + "##......." + "###......",
  eraser: "........." + ".....##.." + "....####." + "...####.." + "..#.##..." + ".#...#..." + "#...#...." + ".#.#....." + "..#......",
  bucket: "...#....." + "..#.#...." + ".#...#..." + "#.....#.." + "#######.." + ".#####.#." + "..###..#." + ".......#." + ".........",
  rect: "........." + "#########" + "#.......#" + "#.......#" + "#.......#" + "#.......#" + "#.......#" + "#########" + ".........",
  text: "#########" + "#...#...#" + "....#...." + "....#...." + "....#...." + "....#...." + "....#...." + "...###..." + ".........",
  nine: "#########" + "#..#.#..#" + "#..#.#..#" + "#########" + "#..#.#..#" + "#########" + "#..#.#..#" + "#..#.#..#" + "#########",
  bone: "##......." + "###......" + ".###....." + "..###...." + "...###..." + "....###.." + ".....###." + "......###" + ".......##",
  camera: "........." + "######..." + "######..#" + "#######.#" + "#########" + "#######.#" + "######..#" + "######..." + ".........",
  bind: ".....##.." + "....##..." + "...##...." + "..######." + "....##..." + "...##...." + "..##....." + ".##......" + ".........",
  script: "........." + "..#...#.." + ".#.....#." + "#...#...#" + "...#....." + ".#.#...#." + "..#...#.." + "........." + ".........",
  play: "#........" + "##......." + "###......" + "####....." + "#####...." + "####....." + "###......" + "##......." + "#........",
  // Drawn for the editor, in the same style.
  /** An eyedropper: a bulb at the top right, a hollow tube running down to the tip. */
  picker: "......##." + ".....####" + "......###" + ".....#.#." + "....#.#.." + "...#.#..." + "..#.#...." + ".#.#....." + "##.......",
  /** A line between two end squares. */
  line: "......###" + "......###" + ".....##.." + "....##..." + "...##...." + "..##....." + ".##......" + "###......" + "###......",
  /** A dashed rectangle: the marching-ants marquee that selects pixels. */
  marquee: "#.#.#.#.#" + "#.......#" + "........." + "#.......#" + "........." + "#.......#" + "........." + "#.......#" + "#.#.#.#.#",
  /** Two triangles facing each other across a dashed vertical axis. */
  mirrorX: "....#...." + "#.......#" + "##..#..##" + "###...###" + "###.#.###" + "###...###" + "##..#..##" + "#.......#" + "....#....",
  /** Two triangles facing each other across a dashed horizontal axis. */
  mirrorY: ".#######." + "..#####.." + "...###..." + "........." + "#.#.#.#.#" + "........." + "...###..." + "..#####.." + ".#######.",
  /** A frame with a filled center: the filled-rectangle switch. */
  frame: "........." + "#########" + "#.......#" + "#..###..#" + "#..###..#" + "#..###..#" + "#.......#" + "#########" + ".........",
  /** The play button's other state. */
  stop: "........." + ".#######." + ".#######." + ".#######." + ".#######." + ".#######." + ".#######." + ".#######." + ".........",
  /** A box seen from the corner: a prefab (a reusable piece). */
  prefab: "..#####.." + ".#....##." + "#######.#" + "#.....#.#" + "#.....#.#" + "#.....#.#" + "#.....##." + "#######.." + ".........",
  /** Angle brackets: a source file. */
  code: "........." + "...#.#..." + "..#...#.." + ".#.....#." + "#.......#" + ".#.....#." + "..#...#.." + "...#.#..." + ".........",
  /** A little ghost: a sprite. */
  sprite: "..#####.." + ".#.....#." + "#..#.#..#" + "#..#.#..#" + "#.......#" + "#.......#" + "#.......#" + "#.#.#.#.#" + ".#.#.#.#.",
  /** A tree of nodes: the hierarchy. */
  tree: "###......" + "#........" + "#.###...." + "#.#......" + "#.#.###.." + "#........" + "#.###...." + "#.#......" + "#.#.###..",
  /** A clapper: animations. */
  anim: "........." + "#########" + "#.#.#.#.#" + "#########" + "#.......#" + "#.......#" + "#.......#" + "#########" + ".........",
  /** A folder: assets. */
  folder: "........." + "###......" + "#..#....." + "#########" + "#.......#" + "#.......#" + "#.......#" + "#########" + ".........",
  /** A cylinder: data (view models). */
  data: "..#####.." + ".#.....#." + ".#######." + ".#.....#." + ".#######." + ".#.....#." + ".#######." + "..#####.." + ".........",
  /** A grid: the pixel grid overlay. */
  grid: "#.#.#.#.#" + "........." + "#.#.#.#.#" + "........." + "#.#.#.#.#" + "........." + "#.#.#.#.#" + "........." + "#.#.#.#.#",
  /** A dashed box with a cross: collider outlines. */
  collider: "##.###.##" + "#.......#" + "...#.#..." + "#...#...#" + "#..#.#..#" + "#.......#" + "........." + "#.......#" + "##.###.##",
  /** Sparkles: post-processing effects. */
  fx: "....#...." + "....#...." + "..#####.." + "....#...." + "....#..#." + "......###" + ".#.....#." + "###......" + ".#.......",
  /** An eye: the color vision preview. */
  eye: "........." + "........." + "..#####.." + ".#..#..#." + "#..###..#" + ".#..#..#." + "..#####.." + "........." + ".........",
  /** Three dots: more. */
  more: "........." + "........." + "........." + "........." + "##.##.##." + "##.##.##." + "........." + "........." + ".........",
} as const satisfies Record<string, string>;

/** The 9x9 grids, one string per row (`RAW` keeps each icon as one literal, rows joined, so the shipped table is small). */
export const ICONS = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, v.match(/.{9}/g) ?? []])) as unknown as { readonly [K in keyof typeof RAW]: readonly string[] };

/** The name of an icon of {@link ICONS}. */
export type IconName = keyof typeof RAW;

/**
 * The SVG path data of an icon: one `M x y h w v1 h-w z` rectangle per horizontal run of lit pixels, in a 9x9 viewBox.
 * Runs merge across a row, so a whole icon is a few dozen commands and every edge falls on a whole pixel.
 *
 * @example
 * iconPath("stop"); // "M1 1h7v1h-7zM1 2h7v1h-7z..."
 */
export function iconPath(name: IconName): string {
  const rows: readonly string[] = ICONS[name];
  let d = "";
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y]!;
    let x = 0;
    while (x < row.length) {
      if (row.charCodeAt(x) !== 35) {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row.charCodeAt(end) === 35) end++;
      d += `M${x} ${y}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  }
  return d;
}

/**
 * The modern line icons the editor draws (24x24, stroked, round caps and joins), one per {@link IconName}. The pixel grids above
 * stay as the 1-bit set (and for the mockup tests); the light theme uses these.
 */
export const LINE_ICONS: Readonly<Record<IconName, string>> = {
  select: "M4 3l7 17 2.5-7.5L21 10z",
  board: "M22 6H2 M22 18H2 M6 2v20 M18 2v20",
  pencil: "M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z M15 5l4 4",
  eraser: "M7 21l-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21 M22 21H7 M5 11l9 9",
  bucket: "M19 11L11 3 2.4 11.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11z M5 2l5 5 M2 13h15 M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4z",
  rect: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
  text: "M4 7V4h16v3 M9 20h6 M12 4v16",
  nine: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 3v18 M16 3v18 M3 8h18 M3 16h18",
  bone: "M17 10c.7-.7 1.69 0 2.5 0a2.5 2.5 0 1 0 0-5 .5.5 0 0 1-.5-.5 2.5 2.5 0 1 0-5 0c0 .81.7 1.8 0 2.5l-7 7c-.7.7-1.69 0-2.5 0a2.5 2.5 0 0 0 0 5c.28 0 .5.22.5.5a2.5 2.5 0 1 0 5 0c0-.81-.7-1.8 0-2.5z",
  camera: "M16 10l5-3v10l-5-3z M3 6h13v12H3z",
  bind: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  script: "M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1 M16 21h1a2 2 0 0 0 2-2v-5a2 2 0 0 1 2-2 2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1",
  play: "M7 4l13 8-13 8z",
  picker: "M2 22l1-1h3l9-9 M3 21v-3l9-9 M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z",
  line: "M5 19L19 5",
  marquee: "M5 3a2 2 0 0 0-2 2 M19 3a2 2 0 0 1 2 2 M21 19a2 2 0 0 1-2 2 M5 21a2 2 0 0 1-2-2 M9 3h1 M9 21h1 M14 3h1 M14 21h1 M3 9v1 M21 9v1 M3 14v1 M21 14v1",
  mirrorX: "M8 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h3 M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3 M12 20v2 M12 14v2 M12 8v2 M12 2v2",
  mirrorY: "M21 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v3 M21 16v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3 M4 12H2 M10 12H8 M16 12h-2 M22 12h-2",
  frame: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M9 9h6v6H9z",
  stop: "M6 6h12v12H6z",
  prefab: "M21 8l-9-5-9 5v8l9 5 9-5z M3 8l9 5 9-5 M12 13v8",
  code: "M16 18l6-6-6-6 M8 6l-6 6 6 6",
  sprite: "M9 10h.01 M15 10h.01 M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  tree: "M21 12h-8 M21 6H8 M21 18h-8 M3 6v4c0 1.1.9 2 2 2h3 M3 10v6c0 1.1.9 2 2 2h3",
  anim: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M7 3v18 M17 3v18 M3 7.5h4 M3 12h18 M3 16.5h4 M17 7.5h4 M17 16.5h4",
  folder: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z",
  data: "M12 2c4.97 0 9 1.34 9 3s-4.03 3-9 3-9-1.34-9-3 4.03-3 9-3z M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5 M3 12c0 1.66 4 3 9 3s9-1.34 9-3",
  grid: "M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18 M15 3v18",
  collider: "M3 7V5a2 2 0 0 1 2-2h2 M17 3h2a2 2 0 0 1 2 2v2 M21 17v2a2 2 0 0 1-2 2h-2 M7 21H5a2 2 0 0 1-2-2v-2 M8 8h8v8H8z",
  fx: "M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z M5 3v4 M3 5h4 M19 17v4 M17 19h4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};
