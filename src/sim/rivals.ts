// Who runs each rival: a chief executive with a name (gender-tagged, so the portrait matches), a motto, the style that the
// company's bot really plays (see bots.ts), and a few lines in character for the newspaper and for offers to your customers.
// Flavour only: nothing here changes what a rival does.

import { loc } from '../i18n/i18n.ts';
export interface RivalPersona {
  /** Chief executive, first name then last name. */ ceo: string; woman: boolean; role: string;
  /** What they say when you look them up. */ motto: string;
  /** Short style tags, shown as chips; the first is the headline. */ style: string[];
  /** One sentence on how they play, true to the bot. */ about: string;
  /** Said when they court one of your customers. */ courting: string[];
  /** Lines for the yearly paper: {ceo} and {name} are filled in. Picked by year. */ news: string[];
}

export const PERSONAS: Record<string, RivalPersona> = {
  fjordflex: {
    ceo: 'Henrik Dahl', woman: false, role: loc('Managing director'), motto: loc('Go where the grid hurts. That is where the money is.'),
    style: [loc('Grid hunter'), loc('Strained towns'), loc('Bids to win')],
    about: loc('The established aggregator: signs customers in the most strained towns and bids hard in every tender.'),
    courting: [loc('We pay a better share, and we pay on time.'), loc('Your customer deserves a partner who knows the grid.')],
    news: [loc('{name}\'s {ceo} says the company will “go wherever the transformers groan”.'), loc('{ceo} of {name} calls the winter tender “the only market that matters this side of 2020”.'), loc('{name} opens a dispatch room in Stålvik. “{ceo} wants to be first on every peak,” a staff member says.'), loc('{ceo} of {name}: “Flexibility is no longer a pilot. It is a trade.”')],
  },
  voltbjorn: {
    ceo: 'Karin Wikström', woman: true, role: loc('Chief executive'), motto: loc('Customers come and go. A battery answers in a second.'),
    style: [loc('Battery first'), loc('Few customers'), loc('Frequency reserve')],
    about: loc('Tech-first: keeps a handful of well-placed customers and buys batteries as soon as one pays back.'),
    courting: [loc('We would put your site next to our batteries. Steadier money.'), loc('Join a fleet that answers in a second.')],
    news: [loc('{name}\'s {ceo} predicts “a battery behind every substation by the end of the decade”.'), loc('{ceo} of {name} on the frequency reserve: “Whoever is there first, earns first.”'), loc('{name} orders more battery modules. {ceo} calls it “a bet on physics, not on prices”.'), loc('{ceo} of {name} warns that late batteries “will be paid in crumbs”.')],
  },
  kilowatt: {
    ceo: 'Gunnar Hägg', woman: false, role: loc('Owner, third generation'), motto: loc('We work for less, and we never forget a customer\'s name.'),
    style: [loc('Discounter'), loc('Low wages'), loc('Poacher')],
    about: loc('A family firm on half wages: takes small sites others turn down, bids far below everyone and courts rivals\' customers.'),
    courting: [loc('My grandfather wired this town. We will look after you better.'), loc('Same flexibility, smaller cut for us. Think it over.')],
    news: [loc('{ceo} of {name} promises to “halve the price of flexibility”.'), loc('{name} undercuts the winter tender again. “We would rather earn a little than nothing,” says {ceo}.'), loc('{ceo} of {name} visits customers personally. “A handshake is worth more than an app.”'), loc('{name}\'s {ceo} on rivals: “They hire consultants. We hire cousins.”')],
  },
  nordvolt: {
    ceo: 'Sigrid Falk', woman: true, role: loc('Chief executive'), motto: loc('The grid will need batteries for as long as it exists. So will we.'),
    style: [loc('Utility-backed'), loc('Builds batteries'), loc('Deep pockets')],
    about: loc('Backed by a southern utility: builds grid batteries while one pays back within six years, with no end date.'),
    courting: [loc('A utility stands behind us. Think of the security.'), loc('We are here for the long haul. Are they?')],
    news: [loc('{name}\'s {ceo} says the utility behind it is “patient, and very large”.'), loc('{ceo} of {name}: “We do not need the frequency reserve to be rich. We need it to exist.”')],
  },
  hemkraft: {
    ceo: 'Frida Sandberg', woman: true, role: loc('Founder'), motto: loc('Ten thousand homes are a power plant. You just have to ask nicely.'),
    style: [loc('Households'), loc('Heat pumps and EVs'), loc('Volume')],
    about: loc('An app for households: signs heat pumps and chargers wherever they earn a little, and lives on volume.'),
    courting: [loc('Our app pays your people for every kilowatt. They will love it.'), loc('Households are the future. Come with us.')],
    news: [loc('{name}\'s {ceo} wants “every heat pump in the north” on the app.'), loc('{ceo} of {name}: “The cheapest power plant is the one people already own.”')],
  },
  bryggan: {
    ceo: 'Ragnar Öhman', woman: false, role: loc('Founder'), motto: loc('Volatility is our friend.'),
    style: [loc('Trader'), loc('Southern zone'), loc('Hourly prices')],
    about: loc('A trading house from the coast: a few batteries in the dearer zone, traded hard against the hourly price.'),
    courting: [loc('We trade every hour. Your site would earn while you sleep.'), loc('Prices swing. We swing with them.')],
    news: [loc('{ceo} of {name} on price spikes: “Other people call them crises. We call them Tuesdays.”'), loc('{name}\'s {ceo} buys more battery time in the south. “Volatility is our friend.”')],
  },
};

export const persona = (id: string): RivalPersona | undefined => PERSONAS[id];
/** A line in character, filled in; `k` picks among the variants (a year, an offer id). */
export function personaLine(id: string, name: string, lines: 'news' | 'courting', k: number): string | undefined {
  const p = PERSONAS[id]; if (!p) return undefined; const arr = p[lines]; if (!arr.length) return undefined;
  return arr[Math.abs(Math.floor(k)) % arr.length].replace(/\{ceo\}/g, p.ceo).replace(/\{name\}/g, name);
}
