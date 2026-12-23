import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame } from '../src/sim/bots.ts';
import * as D from '../src/sim/data.ts';

// Every fault, dilemma and opening the game can raise, read for the slips that crept in before: "ev charger", "batterys", two spaces, a town named twice.
test('wording: news and event cards read as proper sentences', () => {
  assert.equal(D.inText('Frequency reserve (FCR)'), 'frequency reserve (FCR)'); assert.equal(D.inText('EV charger cluster'), 'EV charger cluster');
  const sim = newGame(3, undefined, 'Testbolaget'); const me = sim.companies[0]; for (let i = 0; i < 24 * 40; i++) sim.step();
  const texts: string[] = [];
  for (const n of [1, 3]) for (const a of ['industry', 'freezer', 'genset', 'heatpump', 'ev', 'battery'] as const) {
    for (const t of D.TOWNS) for (const k of D.ASSET_TYPES) me.holdings[t.id][k] = 0;
    me.holdings.T04[a] = n * (a === 'battery' ? D.MODULES_PER_MW : 1);
    for (const kind of ['fault', 'dilemma', 'chance'] as const) for (const f of (kind === 'fault' ? D.FAULTS : kind === 'dilemma' ? D.DILEMMAS : D.OPPORTUNITIES)) {
      me.incidents = []; const inc = sim.raise(me, kind, 'T04', f.key) ?? undefined; if (!inc) continue;
      texts.push(inc.title, inc.text, ...inc.options.flatMap((o) => [o.label, o.detail]));
      me.holdings.T04[a] = n * (a === 'battery' ? D.MODULES_PER_MW : 1);
    }
  }
  texts.push(...sim.events.map((e) => e.text)); assert.ok(texts.length > 150, `${texts.length} texts`);
  for (const x of texts) {
    assert.ok(!/\bev\b|\bfcr\b|batterys|  |undefined|NaN|\{\w+\}/.test(x), x);
    assert.ok(!/\bin (\S+) in \1\b/.test(x), x); assert.ok(!/[.!?] [a-zåäö]/.test(x), x); assert.ok(!/: [A-Z]\w+ (are|pay|lose) /.test(x), x);
    assert.ok(!/your (industrial load|freezer warehouse|heat pump cluster|EV charger cluster) are\b/i.test(x), x); assert.ok(!/\b\d{4,} kkr/.test(x), x);
  }
});
