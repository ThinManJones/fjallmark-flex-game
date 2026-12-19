// Painted busts for people in the game: customers in the town view and your own staff. The same name always gives the same face,
// and women and men get matching hair and beards (isWoman goes by the first name).
import { isWoman } from '../sim/prospects.ts';

/** A small painted bust for the person you talk to: coat and hair colours come from the name, so the same person always looks the same. */
export function portrait(name: string, opts: { woman?: boolean; face?: number } = {}): string {
  let h = 7; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  // Another face for the same name (the founder's face picker); 0 keeps the face everyone else already has.
  if (opts.face) h = (h ^ Math.imul(opts.face, 2654435761)) >>> 0;
  const bit = (k: number, n: number) => Math.floor(h / n ** k) % n;
  const coat = ['#3f5f7a', '#7a4f45', '#4e6b52', '#6b5a7e', '#8a7140', '#3f6166', '#5a5f68'][bit(0, 7)];
  const skin = ['#f0d0b0', '#e2b48e', '#c99470', '#a8734f'][bit(1, 4)];
  const hair = ['#2b2420', '#5a3c26', '#9a6e3c', '#c9a46a', '#8e8a86', '#d8d4cc'][bit(2, 6)];
  // Women: long, bun or bob; men: short, thinning or cropped, sometimes a beard.
  const woman = opts.woman ?? isWoman(name); const style = woman ? [1, 2, 5][bit(3, 3)] : [0, 3, 4][bit(3, 3)];
  const beard = !woman && bit(4, 3) === 0, glasses = bit(5, 4) === 0;
  const sky = ['#5d7f86', '#6f7f63', '#7c6f5f', '#5f6f86'][bit(6, 4)];
  const shade = 'rgba(80,40,20,.28)';
  const back = style === 5 ? `<path d="M20.5 27C19.5 13 44.5 13 43.5 27L44.5 38.5Q32 41 19.5 38.5Z" fill="${hair}"/>` : style === 1 ? `<path d="M20 27C19 12 45 12 44 27L46 46H18Z" fill="${hair}"/>` : style === 2 ? `<circle cx="32" cy="15.5" r="5.5" fill="${hair}"/>` : '';
  const top = style === 0 ? `<path d="M21.6 26C20.5 13.5 43.5 13.5 42.4 26C41 21 37.5 18.8 31 19.6C27.5 20 24 22 21.6 26Z" fill="${hair}"/>`
    : style === 1 || style === 5 ? `<path d="M21.5 27C22 15 42 15 42.5 27C40 20.5 35 19.5 31.5 20C27 20.5 24 23 21.5 27Z" fill="${hair}"/>`
    : style === 2 ? `<path d="M21.8 25C22 15.5 42 15.5 42.2 25C39 20.5 25 20.5 21.8 25Z" fill="${hair}"/>`
    : style === 3 ? `<path d="M21.4 30C20.6 24 21.5 21 23.6 19.6L24.4 27ZM42.6 30C43.4 24 42.5 21 40.4 19.6L39.6 27Z" fill="${hair}"/>`
    : `<path d="M21.6 26.5C20.8 15 43.2 15 42.4 26.5C40.5 22 37 20.6 32 20.6S23.5 22 21.6 26.5Z" fill="${hair}"/>`;
  return `<svg class="face" viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="pb${h}" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="#16201e"/></radialGradient><clipPath id="pc${h}"><circle cx="32" cy="32" r="29"/></clipPath></defs>
    <circle cx="32" cy="32" r="31" fill="#0b1110"/><g clip-path="url(#pc${h})"><rect width="64" height="64" fill="url(#pb${h})"/>${back}
    <path d="M6 66C7 51 17 45 32 45S57 51 58 66Z" fill="${coat}"/><path d="M27.5 37h9v9.5l-4.5 3-4.5-3Z" fill="${skin}"/><path d="M27.5 41.5q4.5 2.5 9 0v-3h-9Z" fill="${shade}"/>
    <path d="M25 45.5l7 9 7-9-3.5-1-3.5 5-3.5-5Z" fill="#efe6cf"/><path d="M25 45.5l7 9-3 5-7-12Zm14 0l-7 9 3 5 7-12Z" fill="#0003"/>
    <circle cx="21.8" cy="29" r="2.6" fill="${skin}"/><circle cx="42.2" cy="29" r="2.6" fill="${skin}"/><ellipse cx="32" cy="28" rx="10.2" ry="12" fill="${skin}"/>
    <path d="M32 40c-5.5 0-9.5-4-10.1-9.5 2 5 5.5 7.5 10.1 7.5s8.1-2.5 10.1-7.5C41.5 36 37.5 40 32 40Z" fill="${shade}"/>
    ${beard ? `<path d="M22 29.5C22.5 41.5 41.5 41.5 42 29.5C40 36.5 37 37.6 32 37.6S24 36.5 22 29.5Z" fill="${hair}"/>` : ''}
    <circle cx="27.6" cy="28.6" r="1.25" fill="#231a14"/><circle cx="36.4" cy="28.6" r="1.25" fill="#231a14"/>
    <path d="M25.6 25.4q2-1.1 4-.3M34.4 25.1q2-.8 4 .3" stroke="${hair === '#d8d4cc' ? '#8e8a86' : hair}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    <path d="M32 29.5l-1.2 3.3h2" stroke="rgba(90,50,30,.45)" stroke-width="1" fill="none" stroke-linecap="round"/>
    <circle cx="26.3" cy="32.6" r="2" fill="#e07a6a" opacity=".22"/><circle cx="37.7" cy="32.6" r="2" fill="#e07a6a" opacity=".22"/>
    <path d="M29 35.4q3 2 6 0" stroke="#8a4a3a" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    ${glasses ? '<g fill="none" stroke="#2a2522" stroke-width="1.1"><circle cx="27.6" cy="28.6" r="3.2"/><circle cx="36.4" cy="28.6" r="3.2"/><path d="M30.8 28.4h2.4"/></g>' : ''}
    ${top}</g><circle cx="32" cy="32" r="29.5" fill="none" stroke="var(--gold)" stroke-width="2.2"/><circle cx="32" cy="32" r="31.2" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="1.2"/></svg>`;
}
