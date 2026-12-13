import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, PLAYER_BOTS } from '../src/sim/bots.ts';

const play = (seed: number, key: string) => newGame(seed, PLAYER_BOTS[key].bot).run();
const cache = new Map<string, ReturnType<typeof play>>();
const game = (seed: number, key: string) => { const id = `${seed}:${key}`; if (!cache.has(id)) cache.set(id, play(seed, key)); return cache.get(id)!; };

test('same seed gives the same game', () => {
  const a = play(7, 'careful').company('player'); const b = play(7, 'careful').company('player');
  assert.equal(a.cash, b.cash); assert.deepEqual(a.ledger, b.ledger);
});
test('different seeds give different games', () => {
  assert.notEqual(game(1, 'careful').company('player').cash, game(2, 'careful').company('player').cash);
});
for (const seed of [1, 2, 3]) {
  test(`seed ${seed}: careful play survives and grows`, () => {
    const p = game(seed, 'careful').company('player');
    assert.equal(p.bankrupt, false); assert.ok(p.cash > 15_000_000);
  });
  test(`seed ${seed}: batteries bought before the market opens are a dangerous bet`, () => {
    const p = game(seed, 'early').company('player');
    assert.ok(p.bankrupt || p.cashAtYearEnd[2016] < 0, 'bankrupt or deep in debt by 2016');
    assert.ok(p.cash < game(seed, 'timed').company('player').cash);
  });
  test(`seed ${seed}: timing ranks the strategies`, () => {
    const cash = (k: string) => game(seed, k).company('player').cash;
    assert.ok(cash('timed') > cash('careful'), 'well-timed batteries beat no batteries');
    assert.ok(cash('careful') > cash('late'), 'late batteries do worse than none');
    assert.ok(cash('idle') < 0, 'doing nothing ends in debt');
  });
  test(`seed ${seed}: the fast reserve saturates`, () => {
    const s = game(seed, 'careful').stats; const y = (n: number) => s.find((x) => x.year === n)!;
    assert.ok(y(2026).fastKrPerMwYear < 0.25 * y(2021).fastKrPerMwYear);
    assert.ok(y(2026).fastSupplyMw > 5 * 60);
  });
  test(`seed ${seed}: congestion appears and local markets open`, () => {
    const s = game(seed, 'careful').stats;
    assert.equal(s.filter((x) => x.year < 2017).reduce((n, x) => n + x.overloadHours, 0), 0);
    assert.ok(s.some((x) => x.localMarkets > 0));
  });
}
