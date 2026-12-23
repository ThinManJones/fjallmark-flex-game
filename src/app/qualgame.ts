// The do-it-yourself qualification job: a framed dialog that hosts one mini game (the meter wiring at an industrial site,
// the activation test at a freezer warehouse, the frequency test of a grid battery, the activation of a charging depot), then shows how it went and sends the score to the sim.
import { loc, upper } from '../i18n/i18n.ts';
import type { Incident } from '../sim/data.ts';
import { QUALJOB } from '../sim/data.ts';
import { activationGame } from './qualActivation.ts';
import { batteryGame } from './qualBattery.ts';
import { chargerGame } from './qualCharger.ts';
import { meterGame } from './qualMeter.ts';
import { esc, icon, money } from './ui.ts';
import { sound } from './sound.ts';
import './qualgame.css';

export interface QualDialog { open(inc: Incident, save: number): void; isOpen(): boolean }

export function createQualGame(answer: (id: number, choice: 'diy' | 'installer', score?: number) => void): QualDialog {
  const root = document.createElement('div'); root.id = 'qualgame'; root.className = 'modal'; document.body.appendChild(root);
  let inc: Incident | null = null; let stop: (() => void) | null = null; let result: { score: number; note: string } | null = null; let save = 0;
  const close = (): void => { stop?.(); stop = null; inc = null; result = null; root.classList.remove('open'); root.innerHTML = ''; };
  const send = (choice: 'diy' | 'installer'): void => { if (!inc) return; const id = inc.id, sc = result?.score; close(); answer(id, choice, choice === 'diy' ? sc : undefined); };
  const verdict = (score: number): { cls: string; head: string; line: string } => score >= QUALJOB.clean
    ? { cls: 'good', head: loc('Clean job'), line: loc`The test passes and you keep ${money(save)} of the fee.` }
    : score >= QUALJOB.pass ? { cls: 'mid', head: loc('It will do'), line: loc`The test passes after some fiddling. You keep ${money(Math.round(save / 2000) * 1000)}.` }
    : { cls: 'bad', head: loc('Botched'), line: loc`The test fails. ${inc?.game === 'meter' ? loc('The installer') : loc('The test firm')} comes after all, and the retest takes two months.` };
  function finish(score: number, note: string): void {
    if (!inc) return; result = { score, note }; const v = verdict(score); sound.play(score >= QUALJOB.clean ? 'fanfare' : score >= QUALJOB.pass ? 'ok' : 'thud');
    const end = root.querySelector<HTMLElement>('.qg-end')!; end.className = `qg-end ${v.cls}`;
    end.innerHTML = loc`<div class="qg-score"><i></i><span><b>${v.head}</b>${esc(note)}</span></div><div class="qg-line">${esc(v.line)}</div><button class="go" data-qg="done">Continue</button>`;
  }
  root.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-qg]'); if (!b) return; e.stopPropagation();
    if (b.dataset.qg === 'done') send('diy'); else if (b.dataset.qg === 'installer') send('installer');
  });
  window.addEventListener('keydown', (e) => { if (inc && e.key === 'Escape') { e.stopImmediatePropagation(); if (result) send('diy'); else send('installer'); } }, true);
  return {
    isOpen: () => !!inc,
    open(i, s) {
      close(); inc = i; save = s; const meter = i.game === 'meter'; const G = i.game === 'battery' ? { ico: 'battery', play: batteryGame, em: loc('Run the frequency test yourselves') } : i.game === 'charger' ? { ico: 'ev', play: chargerGame, em: loc('Run the test yourselves') } : meter ? { ico: 'wrench', play: meterGame, em: loc('Fit the meter yourselves') } : { ico: 'freezer', play: activationGame, em: loc('Run the test yourselves') };
      root.innerHTML = loc`<div class="sheet qg"><div class="qg-head"><span class="qg-ico">${icon(G.ico)}</span><div><em>${G.em} · up to ${money(s)} to keep</em><h2>${esc(upper(i.site ?? ''))}</h2></div>
        <button class="qg-out" data-qg="installer" title="Leave it to the professionals; the test goes as usual">${icon('x')}<span>${meter ? loc('Call the installer') : loc('Call the test firm')}</span></button></div>
        <div class="qg-host"></div><div class="qg-end"></div></div>`;
      root.classList.add('open');
      const host = root.querySelector<HTMLElement>('.qg-host')!;
      stop = G.play(host, { site: i.site ?? '', contact: i.contact ?? '', mw: i.mw ?? 1, seed: i.id * 977 + (i.signed ?? 0), done: finish });
    },
  };
}
