// Who runs each rival: a chief executive with a name (gender-tagged, so the portrait matches), a motto, the style that the
// company's bot really plays (see bots.ts), and a few lines in character for the newspaper and for offers to your customers.
// Flavour only: nothing here changes what a rival does.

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
    ceo: 'Henrik Dahl', woman: false, role: 'Managing director', motto: 'Go where the grid hurts. That is where the money is.',
    style: ['Grid hunter', 'Strained towns', 'Bids to win'],
    about: 'The established aggregator: signs customers in the most strained towns and bids hard in every tender.',
    courting: ['We pay a better share, and we pay on time.', 'Your customer deserves a partner who knows the grid.'],
    news: ['{name}\'s {ceo} says the company will “go wherever the transformers groan”.', '{ceo} of {name} calls the winter tender “the only market that matters this side of 2020”.', '{name} opens a dispatch room in Stålvik. “{ceo} wants to be first on every peak,” a staff member says.', '{ceo} of {name}: “Flexibility is no longer a pilot. It is a trade.”'],
  },
  voltbjorn: {
    ceo: 'Karin Wikström', woman: true, role: 'Chief executive', motto: 'Customers come and go. A battery answers in a second.',
    style: ['Battery first', 'Few customers', 'Frequency reserve'],
    about: 'Tech-first: keeps a handful of well-placed customers and buys batteries as soon as one pays back.',
    courting: ['We would put your site next to our batteries. Steadier money.', 'Join a fleet that answers in a second.'],
    news: ['{name}\'s {ceo} predicts “a battery behind every substation by the end of the decade”.', '{ceo} of {name} on the frequency reserve: “Whoever is there first, earns first.”', '{name} orders more battery modules. {ceo} calls it “a bet on physics, not on prices”.', '{ceo} of {name} warns that late batteries “will be paid in crumbs”.'],
  },
  kilowatt: {
    ceo: 'Gunnar Hägg', woman: false, role: 'Owner, third generation', motto: 'We work for less, and we never forget a customer\'s name.',
    style: ['Discounter', 'Low wages', 'Poacher'],
    about: 'A family firm on half wages: takes small sites others turn down, bids far below everyone and courts rivals\' customers.',
    courting: ['My grandfather wired this town. We will look after you better.', 'Same flexibility, smaller cut for us. Think it over.'],
    news: ['{ceo} of {name} promises to “halve the price of flexibility”.', '{name} undercuts the winter tender again. “We would rather earn a little than nothing,” says {ceo}.', '{ceo} of {name} visits customers personally. “A handshake is worth more than an app.”', '{name}\'s {ceo} on rivals: “They hire consultants. We hire cousins.”'],
  },
  nordvolt: {
    ceo: 'Sigrid Falk', woman: true, role: 'Chief executive', motto: 'The grid will need batteries for as long as it exists. So will we.',
    style: ['Utility-backed', 'Builds batteries', 'Deep pockets'],
    about: 'Backed by a southern utility: builds grid batteries while one pays back within six years, with no end date.',
    courting: ['A utility stands behind us. Think of the security.', 'We are here for the long haul. Are they?'],
    news: ['{name}\'s {ceo} says the utility behind it is “patient, and very large”.', '{ceo} of {name}: “We do not need the frequency reserve to be rich. We need it to exist.”'],
  },
  hemkraft: {
    ceo: 'Frida Sandberg', woman: true, role: 'Founder', motto: 'Ten thousand homes are a power plant. You just have to ask nicely.',
    style: ['Households', 'Heat pumps and EVs', 'Volume'],
    about: 'An app for households: signs heat pumps and chargers wherever they earn a little, and lives on volume.',
    courting: ['Our app pays your people for every kilowatt. They will love it.', 'Households are the future. Come with us.'],
    news: ['{name}\'s {ceo} wants “every heat pump in the north” on the app.', '{ceo} of {name}: “The cheapest power plant is the one people already own.”'],
  },
  bryggan: {
    ceo: 'Ragnar Öhman', woman: false, role: 'Founder', motto: 'Volatility is our friend.',
    style: ['Trader', 'Southern zone', 'Hourly prices'],
    about: 'A trading house from the coast: a few batteries in the dearer zone, traded hard against the hourly price.',
    courting: ['We trade every hour. Your site would earn while you sleep.', 'Prices swing. We swing with them.'],
    news: ['{ceo} of {name} on price spikes: “Other people call them crises. We call them Tuesdays.”', '{name}\'s {ceo} buys more battery time in the south. “Volatility is our friend.”'],
  },
};

export const persona = (id: string): RivalPersona | undefined => PERSONAS[id];
/** A line in character, filled in; `k` picks among the variants (a year, an offer id). */
export function personaLine(id: string, name: string, lines: 'news' | 'courting', k: number): string | undefined {
  const p = PERSONAS[id]; if (!p) return undefined; const arr = p[lines]; if (!arr.length) return undefined;
  return arr[Math.abs(Math.floor(k)) % arr.length].replace(/\{ceo\}/g, p.ceo).replace(/\{name\}/g, name);
}
