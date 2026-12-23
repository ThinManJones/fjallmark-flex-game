// The game's language. English is written where it is used, wrapped in loc: loc('Cash') or loc`Pays ${x} a year`. In Swedish the same text is
// looked up in sv.json. A page (and its worker) holds one language from start to end: changing it reloads the page.
//
// A template is cut at its HTML tags into short texts, and each is looked up on its own with its values as {0}, {1} and so on, so
// loc`<b>Cash</b><span>${x} left</span>` needs "Cash" and "{0} left". Texts in title, aria-label and the like are looked up as well.
// In a Swedish text, {0} is the value, {0?a:b} is a when the value is not empty and b when it is, and {0|is=är|are=är} swaps words.
import sv from './sv.json';

export type Lang = 'en' | 'sv';
export const LANG_KEY = 'fjallmark.lang.v1';
const SV = sv as Record<string, string>;

function choose(): Lang {
  const g = globalThis as { document?: unknown; name?: string; process?: { env?: Record<string, string | undefined> } };
  try {
    if (g.document) return localStorage.getItem(LANG_KEY) === 'sv' ? 'sv' : 'en';
    if (g.name === 'sv') return 'sv'; // a worker is named after the page's language
    return g.process?.env?.GAME_LANG === 'sv' ? 'sv' : 'en';
  } catch { return 'en'; }
}
export const LANG: Lang = choose();
/** The language of the next page load. */
export function rememberLanguage(l: Lang): void { try { localStorage.setItem(LANG_KEY, l); } catch { /* no storage: the game stays as it is */ } }
/** For numbers and dates written by the browser. */
export const LOCALE = LANG === 'sv' ? 'sv' : 'en';

const HOLE = '\u0001';
const ATTR = /(title|aria-label|placeholder|data-label|data-confirm|data-tip|data-risk)="([^"]*)"/g;
/** Plain <b>, <i>, <em>, <u> and <br> stay inside a text; every other tag ends it. */
const INLINE = /^<\/?(b|i|em|u|br)>$/;
const isText = (s: string): boolean => /\p{L}{2}|\p{L}\u0001|\u0001\p{L}|^\p{L}$/u.test(s.replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' '));

/** A piece of a template: a text to look up, or markup that passes through. Holes are marked with HOLE. */
export interface Piece { text: boolean; s: string }
export function pieces(raw: string): Piece[] {
  const out: Piece[] = [];
  const put = (text: boolean, s: string): void => { if (!s) return; const last = out.at(-1); if (!text && last && !last.text) last.s += s; else out.push({ text, s }); };
  const attrs = (s: string): void => { let at = 0; for (const m of s.matchAll(ATTR)) { const from = m.index + m[1].length + 2; put(false, s.slice(at, from)); put(isText(m[2]), m[2]); at = from + m[2].length; } put(false, s.slice(at)); };
  const words = (s: string): void => {
    if (!isText(s)) { put(false, s); return; }
    const edge = /^(?:\s|<[^>]*>)+/; let head = edge.exec(s)?.[0] ?? ''; let body = s.slice(head.length); let tail = '';
    for (let m; (m = /(?:\s+|<[^>]*>)$/.exec(body)); ) { tail = m[0] + tail; body = body.slice(0, -m[0].length); }
    // A tag opened outside the text but closed inside it, or the other way round, goes back in.
    const net = (x: string): number => (x.match(/<(b|i|em|u)>/g)?.length ?? 0) - (x.match(/<\/(b|i|em|u)>/g)?.length ?? 0);
    if (net(body) < 0) { const k = head.lastIndexOf('<'); body = head.slice(k) + body; head = head.slice(0, k); }
    else if (net(body) > 0) { const k = tail.indexOf('>') + 1; body += tail.slice(0, k); tail = tail.slice(k); }
    put(false, head); put(true, body); put(false, tail);
  };
  let run = ''; let at = 0;
  const flush = (): void => { if (/^[^<]*(title|aria-label|placeholder|data-\w+)="/.test(run)) attrs(run); else words(run); run = ''; };
  for (const m of raw.matchAll(/<\/?[a-z][^>]*>/gi)) { run += raw.slice(at, m.index); at = m.index + m[0].length; if (INLINE.test(m[0])) run += m[0]; else { flush(); attrs(m[0]); } }
  run += raw.slice(at); flush();
  return out;
}
/** The text as it stands in the dictionary: its holes numbered from 0. */
export const keyOf = (s: string): string => { let n = 0; return s.replace(/\u0001/g, () => `{${n++}}`); };
export const holes = (chunks: readonly string[]): string => chunks.join(HOLE);

/** A value in a Swedish text: a decimal comma, a space before %, and short words from the dictionary ('low', 'sites'). */
export const show = (v: unknown): string => { const s = String(v); if (LANG === 'en') return s; return /^[<−+-]?\d+(\.\d+)?%?$/.test(s) ? s.replace('.', ',').replace('%', '\u00a0%') : /^[a-z -]+$/.test(s) ? SV[s] ?? s : s; };
type Part = string | { i: number; pick?: (v: string) => string };
function parts(sv: string, first: number): Part[] {
  const out: Part[] = []; let at = 0;
  for (const m of sv.matchAll(/\{(\d+)(?:\?([^{}]*?):([^{}]*)|\|([^{}]*))?\}/g)) {
    out.push(sv.slice(at, m.index)); at = m.index + m[0].length; const i = first + Number(m[1]);
    if (m[2] !== undefined) { const [yes, no] = [m[2], m[3]]; out.push({ i, pick: (v) => (v ? yes : no) }); }
    else if (m[4] !== undefined) { const map = new Map(m[4].split('|').map((x) => x.split('=') as [string, string])); out.push({ i, pick: (v) => map.get(v) ?? map.get('*') ?? v }); }
    else out.push({ i });
  }
  out.push(sv.slice(at)); return out;
}
function compile(raw: string): Part[] {
  const out: Part[] = []; let hole = 0;
  for (const p of pieces(raw)) {
    const n = p.s.split(HOLE).length - 1; const text = p.text ? SV[keyOf(p.s)] : undefined;
    if (text !== undefined) out.push(...parts(text, hole));
    // Between tags a value is shown as in a text; inside a tag (a class, a width) it passes through as it is.
    else { let before = ''; p.s.split(HOLE).forEach((c, k) => { if (k) out.push({ i: hole + k - 1, ...(before.lastIndexOf('<') > before.lastIndexOf('>') ? { pick: (v: string) => v } : {}) }); out.push(c); before += c; }); }
    hole += n;
  }
  return out;
}
/** 1st, 2nd or 1:a, 2:a. */
export const nth = (n: number): string => (LANG === 'sv' ? `${n}:${n <= 2 ? 'a' : 'e'}` : ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`);
/** The noun with a or an; in Swedish en or ett. */
export const an = (noun: string): string => (LANG === 'sv' ? `${/(lager|aggregat|batteri|stålverk|pappersbruk)$/i.test(noun) ? 'ett' : 'en'} ${noun}` : `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`);
/** The first letter in upper case. */
export const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const tagged = new WeakMap<TemplateStringsArray, Part[]>(); const plain = new Map<string, string>();
/** The text in the game's language. */
export function loc(text: string): string;
export function loc(text: TemplateStringsArray, ...values: unknown[]): string;
export function loc(text: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof text === 'string') {
    if (LANG === 'en') return text;
    let s = plain.get(text); if (s === undefined) plain.set(text, s = compile(text).join('')); return s;
  }
  if (LANG === 'en') return String.raw({ raw: text }, ...values);
  let c = tagged.get(text); if (!c) tagged.set(text, c = compile(holes(text)));
  let s = ''; for (const p of c) s += typeof p === 'string' ? p : p.pick ? p.pick(String(values[p.i] ?? '')) : show(values[p.i]); return s;
}
