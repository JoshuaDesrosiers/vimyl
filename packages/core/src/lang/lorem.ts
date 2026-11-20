const LW =
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur".split(
    " ",
  );

/** Deterministic string hash. */
export function hash(s: string): number {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** `n` lorem words picked from `seed`, capitalised. A heading has no final period. */
export function lorem(seed: string, n: number, heading: boolean): string {
  const s = hash(seed);
  const w: string[] = [];
  for (let i = 0; i < n; i++) w.push(LW[(s + i * 7) % LW.length] as string);
  const first = w[0];
  if (first === undefined) return "";
  w[0] = first[0]!.toUpperCase() + first.slice(1);
  return w.join(" ") + (heading ? "" : ".");
}
