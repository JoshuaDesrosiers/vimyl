/** Clamps `v` into `[a, b]`. */
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** Rounds to one decimal. */
export const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Rounds to three decimals. */
export const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Own-property check, so names like `constructor` never hit `Object.prototype`. */
export const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
