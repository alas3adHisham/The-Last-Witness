// Seeded, serializable RNG (mulberry32). The whole state is one 32-bit integer, so a battle can be
// suspended and resumed with exactly the same future rolls.
export interface RngState { s: number }

export function makeRng(seed: number): RngState { return { s: seed >>> 0 }; }

export function next(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Integer in [lo, hi] inclusive. */
export function int(r: RngState, lo: number, hi: number): number { return lo + Math.floor(next(r) * (hi - lo + 1)); }
export function chance(r: RngState, p: number): boolean { return next(r) < p; }
export function shuffle<T>(r: RngState, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) { const j = int(r, 0, i); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
