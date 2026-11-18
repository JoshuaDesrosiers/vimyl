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
