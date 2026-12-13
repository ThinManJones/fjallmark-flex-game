/** Small deterministic random generator (mulberry32). Same seed, same game. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Approximately normal(0,1). */
  normal(): number { return (this.next() + this.next() + this.next() + this.next() - 2) * Math.sqrt(3); }
  chance(p: number): boolean { return this.next() < p; }
}
