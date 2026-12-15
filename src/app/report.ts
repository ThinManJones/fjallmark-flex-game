import './report.css';
import type { Snapshot } from './protocol.ts';

type Ev = Snapshot['events'][number];
type Company = Snapshot['companies'][number];

const INCOME: [string, string][] = [['winter', 'Winter peak reserve'], ['tariff', 'Peak-tariff savings'], ['fast', 'Fast frequency reserve'], ['local', 'Local flexibility'], ['conditional', 'Conditional agreements'], ['arbitrage', 'Price trading']];
const COSTS: [string, string][] = [['lobbying', 'Lobbying'], ['penalties', 'Penalties and incidents'], ['staff', 'Staff'], ['overhead', 'Office and systems'], ['upkeep', 'Service and upkeep'], ['interest', 'Interest'], ['recruit', 'Signing customers'], ['capex', 'Investments'], ['research', 'Research']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const money = (kr: number) => (Math.abs(kr) >= 1e6 ? (Math.abs(kr) / 1e6).toFixed(1) + ' Mkr' : Math.round(Math.abs(kr) / 1000) + ' kkr');
const signed = (kr: number) => (Math.round(kr / 1000) === 0 ? '0 kkr' : (kr < 0 ? '−' : '+') + money(kr));
const tone = (kr: number) => (kr < -500 ? 'neg' : kr > 500 ? 'pos' : '');
const deg = (t: number) => `${t < 0 ? '−' : ''}${Math.abs(t)} °C`;
const worth = (c: Company) => (c as { value?: number }).value ?? c.cash;

/** What the closed year looked like, gathered from the snapshot that opens the new year and the events seen along the way. */
interface Facts {
  year: number; me: string; ledger: Record<string, number>; income: number; costs: number; result: number; cash: number; cashBefore: number;
  coldest?: number; overload?: number; bankrupt: string[]; takeovers: string[]; openings: string[]; lost: number; penalties: number;
}

function headline(f: Facts): { head: string; story: string } {
  const weather = f.coldest !== undefined ? `The coldest hour of ${f.year} reached ${deg(f.coldest)}, and the region's transformers ran above their rating for ${f.overload} ${f.overload === 1 ? 'hour' : 'hours'}.` : `${f.year} passed without weather worth a headline.`;
  const mine = `${f.me} closed the year with a result of ${signed(f.result)} and ${f.cash < 0 ? 'a debt of ' + money(f.cash) : money(f.cash) + ' in the bank'}.`;
  if (f.bankrupt.length) { const n = f.bankrupt[0]; return { head: n === f.me ? `${n} files for bankruptcy` : `${n} goes under`, story: `${n} was declared bankrupt during ${f.year}, and its customers are free to sign elsewhere. ${n === f.me ? weather : mine}` }; }
  if (f.takeovers.length) return { head: 'Takeover redraws the map', story: `${f.takeovers[0]} ${mine}` };
  if (f.openings.length) return { head: 'A new market opens', story: `${f.openings[0]} ${mine}` };
  if (f.result < 0 && f.cash < 0) return { head: `${f.me} ends the year in debt`, story: `${mine} ${weather}` };
  if ((f.overload ?? 0) >= 40) return { head: `Transformers overloaded for ${f.overload} hours`, story: `${weather} Energitillsynen has asked the grid companies to explain how they intend to get through next winter.` };
  if ((f.coldest ?? 0) <= -24) return { head: `Cold snap of ${deg(f.coldest!)} tests the grid`, story: `${weather} ${mine}` };
  if (f.penalties > Math.max(100_000, f.income * 0.25)) return { head: 'Missed deliveries prove costly', story: `${f.me} paid ${money(f.penalties)} in penalties and incident costs during ${f.year}. ${weather}` };
  if (f.result > 0) return { head: `${f.me} reports a profit of ${money(f.result)}`, story: `${mine} ${weather}` };
  if (f.income < 1000) return { head: 'Newcomer still waiting for its first income', story: `${mine} ${weather}` };
  return { head: 'A lean year for flexibility', story: `${mine} ${weather}` };
}

function letters(f: Facts): { text: string; from: string }[] {
  const out: { text: string; from: string }[] = [];
  const h = f.overload ?? 0;
  out.push({ from: 'Energitillsynen, supervision unit',
    text: h === 0 ? 'We recorded no transformer overload in the region this year. We do not expect this to continue without effort.' : h < 20 ? `We recorded ${h} overload ${h === 1 ? 'hour' : 'hours'} this year. This is within what we tolerate, and we will keep counting.` : `We recorded ${h} overload hours this year. We remind all parties that a transformer does not improve with age or with hope.` });
  if (f.lost > 0 || f.penalties > 60_000) out.push({ from: 'Manager, freezer warehouse',
    text: f.lost > 0 ? `${f.lost === 1 ? 'A neighbour of mine has' : 'Several of my neighbours have'} changed provider this year. Nobody here is angry; the other offer was simply read out louder.` : 'We were told the freezers would hardly notice. The freezers noticed, and so did the fish.' });
  if (f.cash < 0) out.push({ from: 'Your bank, corporate desk', text: `Your account stands at −${money(f.cash)}. Interest runs daily, including on public holidays. We look forward to hearing your plan.` });
  if (out.length < 2) out.push(f.result > 0
    ? { from: 'Your bank, corporate desk', text: `We note a positive result of ${money(f.result)}. We have no comment, which you may take as praise.` }
    : { from: 'A reader in the valley', text: 'My heat pump was switched off for an hour in January and I was promised I would not feel it. I did not feel it. I would still like to be asked.' });
  return out.slice(0, 3);
}

/** The annual report: pauses the game at each new year and shows the year just closed as a newspaper front page. */
export function createReport(setSpeed: (hoursPerSecond: number) => void, getSpeed: () => number): { update(s: Snapshot): void; isOpen(): boolean } {
  const el = document.createElement('div'); el.id = 'report'; document.body.appendChild(el);
  let lastHour = -1; let lastYear = -1; let seen: Ev[] = []; let lostAtStart = 0; let speedBefore = 0; let open = false;
  let facts: Facts | undefined; let last: Snapshot | undefined;

  function close(): void { if (!open) return; open = false; el.classList.remove('open'); setSpeed(speedBefore); }
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button[data-continue]')) close(); });
  window.addEventListener('keydown', (e) => { if (!open) return; if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); } else if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); } }, true);

  function gather(s: Snapshot, year: number): Facts {
    const ledger = (s.player.ledgers[year] ?? {}) as unknown as Record<string, number>;
    const sum = (rows: [string, string][]) => rows.reduce((n, [k]) => n + (ledger[k] ?? 0), 0);
    const income = sum(INCOME); const costs = sum(COSTS); const me = s.companies[0];
    const cash = s.player.cashAtYearEnd?.[year] ?? me.cash; const cashBefore = s.player.cashAtYearEnd?.[year - 1] ?? cash - income - costs;
    const closing = seen.map((e) => e.text.match(/^(\d{4}) closes\. Coldest hour (-?\d+) °C, (\d+) transformer/)).find((m) => m && Number(m[1]) === year);
    const names = s.companies.map((c) => c.name);
    return {
      year, me: me.name, ledger, income, costs, result: income + costs, cash, cashBefore,
      coldest: closing ? Number(closing[2]) : undefined, overload: closing ? Number(closing[3]) : undefined,
      bankrupt: names.filter((n) => seen.some((e) => e.text.includes(`${n} is declared bankrupt`))),
      takeovers: seen.filter((e) => /buys the struggling|wins a hostile bid for/.test(e.text)).map((e) => e.text),
      openings: [], lost: Math.max(0, s.player.stats.customersLost - lostAtStart), penalties: Math.max(0, -(ledger.penalties ?? 0)),
    };
  }

  function paint(): void {
    const f = facts!; const s = last!; const { head, story } = headline(f);
    const rows = (list: [string, string][]) => list.filter(([k]) => Math.abs(f.ledger[k] ?? 0) >= 500).map(([k, l]) => `<tr><td>${l}</td><td>${signed(f.ledger[k])}</td></tr>`).join('');
    const table = s.companies.filter((c) => c.active || c.bankrupt || !!c.acquiredBy || c === s.companies[0]).sort((a, b) => Number(a.bankrupt) - Number(b.bankrupt) || worth(b) - worth(a));
    const hasValue = s.companies.some((c) => (c as { value?: number }).value !== undefined);
    const fresh = s.research.filter((r) => r.availableFrom === f.year + 1 || r.standardFrom === f.year + 1);
    const news = [...f.openings.map((t) => `<li>${esc(t)}</li>`), ...fresh.map((r) => `<li><b>${esc(r.name)}</b> ${r.standardFrom === f.year + 1 ? 'is now standard for every company' : 'can now be developed'}.</li>`)];
    el.innerHTML = `<div class="sheet" role="dialog" aria-label="Annual report ${f.year}">
      <div class="mast"><h1>Fjällmarks Energiblad</h1><p>Trade news for the valley's wires, meters and those who live off them</p></div>
      <div class="dateline"><span>New Year issue</span><span>1 January ${f.year + 1}</span><span>The year ${f.year} in review</span></div>
      <div class="cols"><div>
        <h2>${esc(head)}</h2><p class="story">${esc(story)}</p>
        <h3>Letters to the editor</h3>${letters(f).map((l) => `<p class="letter">“${esc(l.text)}”<i>— ${esc(l.from)}</i></p>`).join('')}
        ${news.length ? `<h3>New this year</h3><ul>${news.join('')}</ul>` : ''}
      </div><div>
        <h3>${esc(f.me)}: result for ${f.year}</h3>
        <table>${rows(INCOME) || '<tr><td class="muted">No income yet</td><td></td></tr>'}<tr class="total"><td>Income</td><td>${signed(f.income)}</td></tr>${rows(COSTS)}<tr class="total"><td>Costs</td><td>${signed(f.costs)}</td></tr>
        <tr class="total"><td>Result</td><td class="${tone(f.result)}">${signed(f.result)}</td></tr>
        <tr><td>Cash at year end <span class="muted">(${signed(f.cash - f.cashBefore)} in the year)</span></td><td class="${f.cash < 0 ? 'neg' : ''}">${f.cash < 0 ? '−' : ''}${money(f.cash)}</td></tr></table>
        <h3>League table</h3>
        <table>${table.map((c, i) => `<tr class="${c === s.companies[0] ? 'me' : ''}${c.bankrupt ? ' out' : ''}"><td>${c.bankrupt ? '–' : i + 1}. ${esc(c.name)}${c.bankrupt ? ' (bankrupt)' : ''}</td><td>${c.mw.toFixed(1)} MW</td><td>${worth(c) < 0 ? '−' : ''}${money(worth(c))}</td></tr>`).join('')}</table>
        <p class="muted" style="margin:3px 0 0;font:11px 'Segoe UI',system-ui,sans-serif">Ranked by ${hasValue ? 'company value' : 'cash'}.</p>
      </div></div>
      <div class="foot"><span>The game is paused while you read. It is now ${MONTHS[s.month] ?? ''} ${s.year}.</span><button data-continue>Continue</button></div></div>`;
  }

  return {
    isOpen: () => open,
    update(s: Snapshot): void {
      const restarted = lastHour < 0 || s.hour < lastHour; lastHour = s.hour; last = s;
      if (restarted) { if (open) { open = false; el.classList.remove('open'); } lastYear = s.year; seen = []; lostAtStart = s.player.stats.customersLost; return; }
      if (s.events.length) seen.push(...s.events);
      if (open && facts) { // Market openings are announced in the first days of the new year: add them as they arrive.
        const more = s.events.filter((e) => e.kind === 'market' && /\bopens\b|may now buy/.test(e.text)).map((e) => e.text).filter((t) => !facts!.openings.includes(t));
        if (more.length) { facts.openings.push(...more); paint(); }
        return;
      }
      if (s.year <= lastYear) return;
      const closed = s.year - 1; lastYear = s.year;
      if (s.player.manual && !s.finished && !s.ending) {
        facts = gather(s, closed);
        facts.openings = s.events.filter((e) => e.kind === 'market' && /\bopens\b|may now buy/.test(e.text)).map((e) => e.text);
        speedBefore = getSpeed(); setSpeed(0); open = true; paint(); el.classList.add('open');
      }
      seen = []; lostAtStart = s.player.stats.customersLost;
    },
  };
}
