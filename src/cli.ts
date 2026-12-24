// Headless runner: plays every scripted strategy and prints a yearly summary.
//   npx tsx src/cli.ts [seed] [--detail careful]
import { newGame, PLAYER_BOTS } from './sim/bots.ts';
import { LEDGER_KEYS } from './sim/sim.ts';
import * as D from './sim/data.ts';

const args = process.argv.slice(2);
const seed = Number(args.find((a) => /^\d+$/.test(a)) ?? 1);
const detail = args.includes('--detail') ? args[args.indexOf('--detail') + 1] : undefined;
const k = (n: number) => Math.round(n / 1000).toLocaleString('en-US').padStart(8);
const years = [2014, 2016, 2019, 2022, 2024, 2026, 2030];

console.log(`Seed ${seed}. Cash at year end, thousand kr.`);
console.log('Strategy'.padEnd(54) + years.map((y) => String(y).padStart(8)).join('') + '  Outcome');
for (const [key, { label, bot }] of Object.entries(PLAYER_BOTS)) {
  const t0 = Date.now();
  const sim = newGame(seed, bot).run();
  const p = sim.company('player');
  console.log(label.padEnd(54) + years.map((y) => (p.cashAtYearEnd[y] === undefined ? '       -' : k(p.cashAtYearEnd[y]))).join('') + '  ' + (p.bankrupt ? `bankrupt ${p.bankruptAt}` : 'survives') + `  (${Date.now() - t0} ms)`);
  if (detail === key) {
    console.log('\n year ' + LEDGER_KEYS.map((x) => x.padStart(9)).join('') + '     cash');
    for (let y = D.START_YEAR; y <= D.END_YEAR; y++) { const l = p.ledger[y]; if (l) console.log(` ${y} ` + LEDGER_KEYS.map((x) => k(l[x]).padStart(9)).join('') + k(p.cashAtYearEnd[y] ?? p.cash).padStart(9)); }
    console.log('\n World: year  fast kr/MW/yr  supply MW  FM3  FM4 kr/MWh  overload h  unserved h  local mkts  min temp  disturbances  scarcity h');
    for (const s of sim.stats) console.log(`        ${s.year} ${k(s.fastKrPerMwYear)}k ${s.fastSupplyMw.toFixed(0).padStart(9)} ${s.priceFM3.toFixed(0).padStart(6)} ${s.priceFM4.toFixed(0).padStart(5)} ${String(s.overloadHours).padStart(12)} ${String(s.unservedHours).padStart(11)} ${String(s.localMarkets).padStart(10)} ${s.minTemp.toFixed(1).padStart(10)} ${String(s.disturbances).padStart(10)} ${String(s.scarcityHours).padStart(10)}`);
    console.log('\n Rivals: ' + sim.companies.filter((c) => c.id !== 'player').map((c) => `${c.name} ${k(c.cash).trim()}k${c.bankrupt ? ' (bankrupt ' + c.bankruptAt + ')' : ''}, ${sim.count(c, 'battery')} batteries, ${sim.sites(c)} sites`).join(' | ') + '\n');
  }
}
