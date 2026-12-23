// Both languages say the same things: every text in the game has a Swedish version with the same values in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { holes, keyOf, pieces } from '../src/i18n/i18n.ts';

const root = path.join(import.meta.dirname, '..');
const SV = JSON.parse(fs.readFileSync(path.join(root, 'src/i18n/sv.json'), 'utf8')) as Record<string, string>;

/** Every text handed to loc in the game's code, with the place it was found. */
function texts(): Map<string, string> {
  const out = new Map<string, string>();
  for (const dir of ['src/app', 'src/sim']) for (const name of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.ts'))) {
    const file = `${dir}/${name}`; const src = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const found = (chunks: string[], at: ts.Node): void => { for (const p of pieces(holes(chunks))) if (p.text) out.set(keyOf(p.s), `${file}:${src.getLineAndCharacterOfPosition(at.getStart()).line + 1}`); };
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && n.expression.getText() === 'loc') for (const a of n.arguments) if (ts.isStringLiteralLike(a)) found([a.text], a);
      if (ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'loc') { const t = n.template; found(ts.isTemplateExpression(t) ? [t.head.text, ...t.templateSpans.map((s) => s.literal.text)] : [t.text], t); }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}

test('every text in the game has a Swedish version', () => {
  const missing = [...texts()].filter(([key]) => SV[key] === undefined).map(([key, at]) => `${at} ${key}`);
  assert.deepEqual(missing, []);
});

/** Texts the page shows without handing them to loc: an English unit or word in a template, or a whole sentence in a string. */
function bare(): string[] {
  const out: string[] = []; const isLoc = (n: ts.Node): boolean => (ts.isTaggedTemplateExpression(n) && n.tag.getText() === 'loc') || (ts.isCallExpression(n) && n.expression.getText() === 'loc');
  const WORDS = /\/yr\b|(?<![:\w-])(people|person|years?|months?|days?|hours?|minutes?|towns?|sites?|customers?|each|per|none|nobody|from|until|with|your|the)\b/;
  for (const dir of ['src/app', 'src/sim']) for (const name of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.ts'))) {
    const src = ts.createSourceFile(name, fs.readFileSync(path.join(root, dir, name), 'utf8'), ts.ScriptTarget.Latest, true);
    const say = (n: ts.Node, text: string): void => { out.push(`${dir}/${name}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${text.trim().slice(0, 90)}`); };
    /** Words chosen in a value: `${n === 1 ? 'person' : 'people'}`. Comparisons and calls are not shown. */
    const words = (e: ts.Node): void => { if (ts.isParenthesizedExpression(e)) words(e.expression); else if (ts.isConditionalExpression(e)) { words(e.whenTrue); words(e.whenFalse); } else if (ts.isStringLiteral(e) && !e.text.startsWith('<') && WORDS.test(e.text)) say(e, e.text); };
    const visit = (n: ts.Node): void => {
      if (ts.isTemplateExpression(n) && !isLoc(n.parent) && !ts.isTaggedTemplateExpression(n.parent)) {
        // Only what stands between tags is read by the player; a class or a width inside one is not.
        let inTag = false; const text = (t: string): string => { let shown = ''; for (const ch of t) { if (ch === '<') inTag = true; else if (ch === '>') { inTag = false; shown += ' '; } else if (!inTag) shown += ch; } return shown; };
        const parts = [text(n.head.text)]; for (const s of n.templateSpans) { if (!inTag) words(s.expression); parts.push(text(s.literal.text)); }
        if (parts.some((t) => WORDS.test(t)) && !/\[data-/.test(parts.join(''))) say(n, parts.join('…'));
      }
      if (ts.isStringLiteral(n) && !isLoc(n.parent) && /^[A-Z][a-z']*( [\w'-]+,?){4}/.test(n.text)) say(n, n.text);
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out;
}

test('no English text is shown without going through loc', () => { assert.deepEqual(bare(), []); });

test('Swedish texts only use values that the English text has', () => {
  const faults: string[] = [];
  for (const [en, sv] of Object.entries(SV)) {
    const count = [...en.matchAll(/\{\d+\}/g)].length;
    for (const m of sv.matchAll(/\{(\d+)/g)) if (Number(m[1]) >= count) faults.push(`${en} => ${sv}`);
    const named = (s: string): string => [...new Set([...s.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]))].sort().join();
    if (named(en) !== named(sv) && !/^\{what\} \{are\}|\. \{what\} \{are\}/.test(en)) faults.push(`${en} => ${sv}`);
  }
  assert.deepEqual(faults, []);
});

const run = (lang: string, code: string): string => execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], { cwd: root, env: { ...process.env, GAME_LANG: lang }, encoding: 'utf8', maxBuffer: 1 << 28 });

test('the language changes the words and nothing else', () => {
  const code = `import { newGame } from './src/sim/bots.ts'; import { newGridGame } from './src/sim/dso.ts';
    const f = newGame(7); const g = newGridGame(7, { name: 'Prov', mapSeed: 0, level: 'medium' }); for (let i = 0; i < 24 * 900; i++) { f.step(); g.step(); }
    console.log(JSON.stringify([f.companies.map((c) => [c.id, c.cash, c.holdings]), g.utility.debt, g.companies.map((c) => c.cash), f.events.length, g.events.length]));`;
  assert.equal(run('sv', code), run('en', code));
});

test('a game saved in one language goes on in the other', () => {
  const save = run('en', `import { newGame } from './src/sim/bots.ts'; import { saveGame } from './src/sim/save.ts'; const s = newGame(3, undefined, 'Prov'); for (let i = 0; i < 24 * 40; i++) s.step(); console.log(saveGame(s));`);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fjallmark-')), 'save.json'); fs.writeFileSync(file, save);
  const [goals, news] = JSON.parse(run('sv', `import fs from 'node:fs'; import { loadGame } from './src/sim/save.ts'; const { sim } = loadGame(fs.readFileSync(${JSON.stringify(file)}, 'utf8')); console.log(JSON.stringify([sim.companies[0].goals.map((g) => g.title), sim.events[0].text]));`)) as [string[], string];
  assert.ok(goals.length > 0); for (const g of goals) assert.ok(Object.values(SV).includes(g), g); assert.match(news, /^Januari 2012/);
});
