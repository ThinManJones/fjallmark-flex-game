// Shared shape of the qualification mini games (the meter wiring job and the activation test).
// The shell (qualgame.ts) opens a framed dialog and mounts one game into `host`; the game calls `done` once.

export interface QualGameOpts {
  /** The customer's site name, e.g. "Nordberg rolling mill". */
  site: string;
  /** The contact's first name, for a line or two of flavour. */
  contact: string;
  /** The flexible load the site should show, MW (industry ~5, freezer ~0.3). */
  mw: number;
  /** Deterministic per incident: use it to vary the puzzle (new Rng(seed) from src/sim/rng.ts). */
  seed: number;
  /** Score 0..1 (>= 0.75 clean job, 0.4..0.75 passes with a fiddly meter, < 0.4 fails) and one short sentence on how it went. */
  done: (score: number, note: string) => void;
}
/** Mounts the game into host and returns a cleanup that stops timers and listeners. */
export type QualGame = (host: HTMLElement, opts: QualGameOpts) => () => void;
