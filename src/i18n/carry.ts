// A saved game holds texts already written in the language it was played in: the news, open cards and the board's goals. When the game is
// loaded in the other language they are translated here. A text that cannot be traced to the dictionary stays as it is.
import sv from './sv.json';
import { type Lang } from './i18n.ts';

interface Pattern { probe: string; test: RegExp; order: string[]; swaps: Record<string, Map<string, string>>; to: string }
const HOLE = /\{(\w+)(?:\|([^{}]*))?\}/g;
/** Values that need no dictionary: figures, and names of people, towns and companies. */
const FIGURE = /^[+−-]?\d[\d\s.,:]*(%|MW|MWh|kr|kkr|tkr|Mkr)?$/; const NAME = /^(?!(?:The|A|An|En|Ett|Your|Din|Ditt|Dina)\b)(?:\p{Lu}[\p{L}.]*|hamn|&|,)(?:,? (?:\p{Lu}[\p{L}.]*|hamn|&))*$/u;
const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pairs = Object.entries(sv as Record<string, string>);

function pattern(from: string, to: string): Pattern | undefined {
  // {0?a:b} only says whether a value was there, so it cannot be read backwards.
  if (/\{\w+\?/.test(from + to) || /\{\w+\|/.test(to)) return undefined;
  const order: string[] = []; const swaps: Pattern['swaps'] = {}; let test = ''; let at = 0; let probe = '';
  const text = (s: string): void => { test += literal(s); if (s.length > probe.length) probe = s; };
  for (const m of from.matchAll(HOLE)) {
    text(from.slice(at, m.index)); at = m.index + m[0].length;
    if (m[2] !== undefined) { const list = m[2].split('|').map((x) => x.split('=') as [string, string]); if (list.some(([k]) => k === '*')) return undefined; swaps[m[1]] = new Map(list.map(([k, v]) => [v, k])); test += `(${list.map(([, v]) => literal(v)).join('|')})`; }
    else test += '(.+?)';
    order.push(m[1]);
  }
  text(from.slice(at));
  if (!order.length || probe.trim().length < 5 || [...to.matchAll(HOLE)].some((m) => !order.includes(m[1]))) return undefined;
  return { probe, test: new RegExp(`^${test}$`, 's'), order, swaps, to };
}

/** Turns texts written in the other language into `to`. */
export function translator(to: Lang): (text: string) => string {
  const exact = new Map<string, string>(); const patterns: Pattern[] = [];
  for (const [en, se] of pairs) {
    const [a, b] = to === 'sv' ? [en, se] : [se, en];
    if (!/\{\w+/.test(a)) { if (!exact.has(a)) exact.set(a, b); continue; }
    const p = pattern(a, b); if (p) patterns.push(p);
  }
  patterns.sort((a, b) => b.probe.length - a.probe.length);
  const number = (s: string): string => (to === 'sv' ? s.replace(/^([+−-]?\d+)\.(\d+)/, '$1,$2').replace(/%$/, '\u00a0%').replace(/ kkr$/, ' tkr') : s.replace(/^([+−-]?\d+),(\d+)/, '$1.$2').replace(/\u00a0%$/, '%').replace(/ tkr$/, ' kkr'));
  const one = (s: string): string | undefined => {
    const hit = exact.get(s); if (hit !== undefined) return hit;
    for (const p of patterns) {
      if (!s.includes(p.probe)) continue; const m = p.test.exec(s); if (!m) continue;
      // One value that cannot be translated would leave a sentence in two languages.
      const value: Record<string, string> = {}; let known = true;
      p.order.forEach((k, i) => { const raw = m[i + 1]; const v = p.swaps[k]?.get(raw) ?? value[k] ?? (FIGURE.test(raw) ? number(raw) : one(raw) ?? (NAME.test(raw) ? raw : undefined)); if (v === undefined) known = false; else value[k] = v; });
      if (!known) continue;
      return p.to.replace(HOLE, (_, k: string) => value[k]);
    }
    return undefined;
  };
  return (s) => {
    const whole = one(s); if (whole !== undefined) return whole;
    // Some texts are several put together: translate them only if every sentence is known.
    const bits = s.split(/(?<=[.!?]) (?=\p{Lu})/u).map(one); return bits.length > 1 && bits.every((b) => b !== undefined) ? bits.join(' ') : s;
  };
}

/** Translates every text inside a piece of saved state, in place. Keys such as 'tariff' or 'T04' are left alone. */
export function translateTexts(o: unknown, tr: (text: string) => string): void {
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') { if (/^\p{Lu}.*\p{Ll}| /u.test(v)) (o as Record<string, unknown>)[k] = tr(v); } else translateTexts(v, tr);
  }
}
