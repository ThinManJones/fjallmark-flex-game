// Sound cues shared by the qualification mini games: a bell when a test phase changes, soft ticks for the last seconds
// of a phase, and a cue when the measured value enters or leaves the band. Games call update() every frame; it only
// makes a sound on a change, and never more often than the throttles allow.
import { sound } from './sound.ts';

export interface TestSounds { update(phase: string, secondsLeft: number, inBand: boolean | null): void }

/** phase: the label the game shows (Ready / Test over make no sound); inBand: null while the band does not count yet. */
export function testSounds(): TestSounds {
  let lastPhase = ''; let lastTick = Infinity; let band: boolean | null = null; let bandAt = 0;
  return {
    update(phase, secondsLeft, inBand) {
      const live = phase !== 'Ready' && phase !== 'Test over';
      if (phase !== lastPhase) { if (live && lastPhase) sound.play('phase'); lastPhase = phase; lastTick = Infinity; }
      if (live) {
        const s = Math.ceil(secondsLeft);
        if (s <= 3 && s >= 1 && s < lastTick) { sound.play('tick'); lastTick = s; }
      }
      const now = performance.now();
      if (!live || inBand === null) { band = null; return; }
      if (band !== null && inBand !== band && now - bandAt > 900) { sound.play(inBand ? 'band' : 'buzz'); bandAt = now; }
      if (band === null || now - bandAt > 900 || inBand === band) band = inBand;
    },
  };
}
