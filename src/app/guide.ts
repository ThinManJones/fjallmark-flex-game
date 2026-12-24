import { LANG, loc } from '../i18n/i18n.ts';
import './guide.css';

/** One encyclopedia entry: the real concept, how each of the two games treats it, and a flex-wiki page where one exists. */
interface Topic { id: string; title: string; group: string; text: string; /** How it shows in the flexibility company's game. */ game: string; /** And in the grid company's. */ grid: string; slug?: string }

const WIKI = LANG === 'sv' ? 'https://flexnavet.se/wiki/' : 'https://flexnavet.se/en/wiki/';

const TOPICS: Topic[] = [
  { id: 'flexibility', group: loc('Basics'), title: loc('Flexibility'), slug: 'flexibility',
    text: loc('Flexibility is the ability to change how much electricity is used or produced, and when, in response to a signal. The power system needs it because supply and demand must match every second, and because wires and transformers have limits. A freezer that can wait an hour and a battery that can discharge on request are both flexibility.'),
    game: loc('Every megawatt in your portfolio is flexibility that you have signed, and you earn by placing it where the grid or a customer needs it.'),
    grid: loc('You do not sell flexibility, you buy it: a freezer that waits an hour on a January evening leaves room for somebody else on the same transformer.') },
  { id: 'demand-response', group: loc('Basics'), title: loc('Demand response'), slug: 'demand-response',
    text: loc('Demand response means customers changing their use of electricity. It can be implicit, where a customer reacts to a price or tariff on their own, or explicit, where a promised change is sold as a service and checked afterwards. Most of the debate about a tariff or a market rule is really about which of the two it encourages.'),
    game: loc('Peak-tariff savings are the implicit kind, and the reserves and local markets are the explicit kind.'),
    grid: loc('Your peak tariff is the implicit kind: households move load when the price tells them to. Your local tenders and flexible agreements are the explicit kind, which you can count on.') },
  { id: 'fsp', group: loc('Basics'), title: loc('Flexibility service provider'), slug: 'aggregation',
    text: loc('A flexibility service provider sells flexibility to grid companies and the system operator on behalf of the customers who own the equipment. Most single sites are too small to sell anything alone, so the provider gathers many of them into a portfolio that can bid as one resource. This gathering is called aggregation.'),
    game: loc('You are one of four providers in the region, and each site you sign adds to the megawatts you can offer.'),
    grid: loc('The flexibility companies bid in your local tenders. A town where they have signed few customers cannot give you much, whatever you pay, so you may help them with a bonus or send your flex developer.') },
  { id: 'vpp', group: loc('Basics'), title: loc('Virtual power plant'), slug: 'virtual-power-plant',
    text: loc('A virtual power plant is a group of small resources, such as heat pumps, chargers and batteries, steered together by software so that they act like one plant. No single unit matters much, but the group can deliver a dependable block of power. The steering system is as important as the equipment.'),
    game: loc('Research into control tools is what lets a group of small sites behave well enough to serve the more demanding markets.'),
    grid: loc('You never see the single freezer or charger. You see megawatts offered in a town, and the company behind them has to make them behave.') },
  { id: 'dso', group: loc('The grid'), title: loc('Grid company (DSO)'), slug: 'distribution-system-operator',
    text: loc('A distribution system operator owns and runs the local and regional wires in an area and is the only one allowed to do so there. It connects customers, charges grid tariffs and must keep its equipment within safe limits. When a part of its grid is short of capacity, it can either build more or pay for flexibility.'),
    game: loc('The grid companies around each town are your customers in the local flexibility market, and their transformers are what you relieve.'),
    grid: loc('This is you. You own the wires and transformers of ten towns, connect those who ask, and live on what the regulator lets you bill.') },
  { id: 'tso', group: loc('The grid'), title: loc('System operator (TSO)'), slug: 'transmission-system-operator',
    text: loc('The transmission system operator runs the high-voltage backbone of the country and is responsible for keeping the whole system in balance. It buys reserves that can respond when frequency drifts or when a cold evening strains supply. It is the buyer in every balancing market.'),
    game: loc('Riksnätet, the state grid company, plays this role: it runs the backbone on the map, the winter peak reserve and the frequency containment reserve (FCR). It makes no power itself: Fjällkraft\'s dam and reserve plants sell to it like everyone else.'),
    grid: loc('Riksnätet, the state grid company, runs the backbone above your towns. It decides nothing in your grid, but its reserves compete with you for the same flexible customers.') },
  { id: 'transformer', group: loc('The grid'), title: loc('Transformer loading'), slug: 'distribution-transformer',
    text: loc('A transformer steps voltage down on the way to customers and is rated for a certain power. Running above the rating heats it, shortens its life and in the end trips protection. Load is highest on cold weekday evenings, so a few hours a year decide whether a transformer is big enough.'),
    game: loc('The Grid loading lens on the map shows how hard each town\'s transformer has been working, and hours above its rating are counted as overload hours.'),
    grid: loc('Each town hangs on one transformer. Its limit decides how much load you may connect, load over the limit is cut, and an old transformer may break down.') },
  { id: 'congestion', group: loc('The grid'), title: loc('Congestion'), slug: 'congestion-management',
    text: loc('Congestion is when a part of the grid cannot carry all the power that customers want to move through it. At the national level it is handled with prices and redispatch, and at the local level with flexibility markets, connection terms and tariffs. Building more grid solves it for good but takes years.'),
    game: loc('Towns whose transformers run hot are where local tenders appear and where your megawatts are worth the most.'),
    grid: loc('Every town in the list shows its expected peak three years ahead as a share of its limit. Around 100% you should already have decided what to do.') },
  { id: 'reinforce', group: loc('The grid'), title: loc('Reinforcement or flexibility'), slug: 'grid-capacity-utilization',
    text: loc('A grid company can meet growing load by building new lines and transformers, or by using what it has more fully. Flexibility buys time when building is slow, and sometimes removes the need to build at all. It has to be cheaper than the investment it replaces to be chosen.'),
    game: loc('When a town\'s grid is reinforced, its local market shrinks, so income tied to a single weak transformer does not last for ever.'),
    grid: loc('This is your main choice. A larger transformer takes about three years and lasts, and it adds to what you may bill. Flexibility is quicker and cheaper, but you pay for it every winter.') },
  { id: 'flex-connection', group: loc('The grid'), title: loc('Flexible connections'), slug: 'flexible-connection-agreements',
    text: loc('A flexible connection lets a customer connect sooner or more cheaply in exchange for accepting that the grid company may limit them at times. It is a rule agreed once, in contrast with a market where the customer bids every time. The two tools are meant to work side by side.'),
    game: loc('The game has the Swedish form, conditional agreements (villkorade avtal), as a product in Markets. They are also one reason real grid companies need less market flexibility than their peak load suggests.'),
    grid: loc('A big customer who finds no room can start at once on a flexible agreement. You get about half the fee, and it is the first to be cut on overloaded evenings.') },
  { id: 'revenue-cap', group: loc('The grid'), title: loc('The revenue cap'),
    text: loc('A grid company has no competitors, so a regulator decides how much it may bill its customers. In Sweden, Energimarknadsinspektionen sets this cap for four years at a time. It covers a return on the value of the grid, wear, and reasonable running costs, and it moves up or down with the quality of supply.'),
    game: loc('The grid companies that buy your flexibility live under this cap. When it began to cover flexibility as well as copper, they had a reason to buy.'),
    grid: loc('The Regulator page shows what your cap is made of. A new transformer raises it, because the grid is worth more, and years with many dark minutes lower it.') },
  { id: 'reliability', group: loc('The grid'), title: loc('Minutes without power (SAIDI)'),
    text: loc('SAIDI is the average number of minutes a customer is without power in a year. Storms and falling trees cause most of it in the countryside, which is why grid companies clear forest, bury lines and install switches they can operate from a desk. In Sweden, customers who lose power for more than twelve hours are entitled to compensation.'),
    game: loc('You are not judged on this, but the grid companies are. Flexibility that keeps a transformer under its limit keeps the lights on.'),
    grid: loc('The regulator\'s norm is 90 minutes. Fewer earns you a bonus the year after, more costs you. Repair crews, buried lines, research and an automation engineer all bring it down.') },
  { id: 'tariff', group: loc('Ways to earn'), title: loc('Peak-tariff savings'), slug: 'power-tariffs-and-home-batteries',
    text: loc('Many grid tariffs charge for the highest power a customer draws in a month, as well as for energy. Trimming that peak by shifting load or discharging a battery lowers the bill. The saving is steady but small next to what reserve markets have paid in good years.'),
    game: loc('Assets set to peak-tariff savings earn a modest, dependable income that you share with the customer, with no tender to win.'),
    grid: loc('You can bring in a peak tariff town by town. It costs money to set up, works from a later year, and takes a slice off the town\'s peak for good.') },
  { id: 'winter', group: loc('Ways to earn'), title: loc('Winter peak reserve'), slug: 'capacity-adequacy-and-flexibility-as-the-missing-reserve',
    text: loc('On the coldest winter evenings, demand can come close to everything the system can supply. Some system operators pay large consumers and plants to stand ready through the winter and to cut back or start up when asked. The payment is for being available over many hours, which suits industry better than short-duration batteries.'),
    game: loc('Riksnätet contracts megawatts for the winter months, pays for standing by, and charges a penalty for every megawatt-hour you fail to deliver when called.'),
    grid: loc('Riksnätet buys this one, not you. Its calls often come on the same cold evenings when your own transformers are full.') },
  { id: 'ffr', group: loc('Ways to earn'), title: loc('Frequency containment reserve (FCR)'), slug: 'balancing-markets',
    text: loc('The grid frequency must stay near 50 Hz. FCR-N follows the small swings of normal operation, answering in proportion between 49.90 and 50.10 Hz. FCR-D catches disturbances, when a large plant or cable trips and the frequency falls below 49.90 Hz. The need for both is roughly flat over the years, so once enough batteries arrive the price sags. The faster FFR product, which grows as spinning mass leaves the system, is separate and not in this game.'),
    game: loc('This market opens part way through the game to batteries and to aggregated loads that have passed prequalification. The game merges FCR-N and FCR-D into one product, priced like FCR-D. Your battery\'s own test follows the FCR-N droop.'),
    grid: loc('This market belongs to Riksnätet. When it pays well, flexibility companies would rather sell there than in your local tenders.') },
  { id: 'local', group: loc('Ways to earn'), title: loc('Local flexibility markets'), slug: 'flexibility-market',
    text: loc('In a local flexibility market a grid company buys reductions in load, or extra production, in the specific area where its grid is strained. Location is everything: a megawatt on the wrong side of the transformer is worth nothing. These markets are young and volumes are small next to the balancing markets.'),
    game: loc('Once the reform arrives, grid companies run tenders in towns with hot transformers, and only your assets in that town can bid.'),
    grid: loc('You ask for megawatts in a town and set the most you will pay; the tender runs on 1 November. A pilot lets you begin before the rules open for everyone, and from 2021 the regulator covers the cost.') },
  { id: 'conditional', group: loc('Ways to earn'), title: loc('Conditional agreements (villkorade avtal)'), slug: 'villkorade-avtal',
    text: loc('A conditional agreement splits a customer\'s grid connection into a guaranteed part and a controllable part. When the grid is congested, the grid company sends a signal and the controllable part must be curtailed within fifteen minutes. In return the customer connects sooner, larger or cheaper than the grid would otherwise allow. It is the Swedish form of the flexible connection agreement in EU law. Where a local flexibility market exists it is used first, and the agreement is the backstop, usually without payment for the curtailment itself. The flexibility industry warns that a free backstop can starve the markets of the volume they need.'),
    game: loc('After the reform, expected around 2022, a load group in a town with a strained transformer can be placed under a conditional agreement in Markets. It pays a fixed fee all year with no tender and no bidding. In reality the customer\'s reward is the faster or cheaper connection, not cash; the game turns that value into a yearly fee you share with the customer. Its calls are unpaid, a missed call is fined, and every megawatt under one makes the grid company tender less on the local market in that town, for you and for your rivals.'),
    grid: loc('You offer these to waiting customers in the town\'s list or in its close-up. Drawing one up costs a little, and nothing if you have a flex developer. At most a quarter of a transformer may be on them, until research raises it.') },
  { id: 'arbitrage', group: loc('Ways to earn'), title: loc('Batteries, trading and balancing'), slug: 'energy-storage',
    text: loc('A battery can charge when electricity is cheap and discharge when it is dear. The income depends on how much prices swing within a day, and each cycle wears the cells a little. Trading alone has seldom paid for a battery, so owners combine it with other services.'),
    game: loc('A battery set to trading and balancing earns from the daily spread in its zone\'s price, more on the days when prices spike, and from about 2020 a growing fee from the balancing markets (aFRR, later mFRR). Once the frequency reserve fills up, this is where batteries go.'),
    grid: loc('Others own the batteries here. A battery in a tight town may bid in your tender, and a cheap hour at night can still be a full hour in your grid.') },
  { id: 'evenings', group: loc('Ways to earn'), title: loc('Price spikes'), slug: 'scarcity-price-evenings',
    text: loc('On some winter weekdays the price climbs through the afternoon to a sharp peak in the early evening, when wind is low and heating and cooking coincide. A few such hours can hold a large part of a year\'s trading income. They are also the hours when grids and reserves are most strained.'),
    game: loc('Cold, still evenings raise the price, load the transformers and trigger winter reserve calls all at once.'),
    grid: loc('High prices tend to come on the same cold, still evenings that fill your transformers. Prices themselves do not reach your books.') },
  { id: 'tenders', group: loc('Markets'), title: loc('Pay-as-bid tenders'),
    text: loc('In a pay-as-bid tender each seller names a price, the buyer accepts the cheapest offers until the need is filled, and each winner is paid its own bid. Bidding low wins volume at a thin margin, and bidding high earns more per megawatt at the risk of winning nothing. The alternative, where all winners get the price of the last accepted bid, rewards bidding at cost.'),
    game: loc('You set a bid for each product in the Markets view, and rivals\' bids decide how much of your volume is accepted.'),
    grid: loc('You are the buyer. You set the ceiling for each town, and every winner is paid its own bid. A low ceiling saves money and may leave you short.') },
  { id: 'payments', group: loc('Markets'), title: loc('Availability and activation'),
    text: loc('Flexibility is usually paid in two parts. An availability payment is for standing ready over a period, and an activation payment is for the energy delivered when the buyer calls. Products that are called rarely live on the first part, and the penalty for failing a call is what keeps the promise honest.'),
    game: loc('The winter reserve and frequency reserve pay mainly for availability, and a missed call costs a penalty that can wipe out a season\'s income.'),
    grid: loc('You pay for the winter you book, whether it turns out mild or cold. That is why the regulator counts it as a cost and not as a building.') },
  { id: 'baseline', group: loc('Markets'), title: loc('Baselines and delivery'), slug: 'baseline-methods',
    text: loc('To pay for a reduction, the buyer must know what the customer would have used otherwise. This estimate is the baseline, and delivery is measured as the gap between it and metered use. A poor baseline pays for changes that never happened or misses ones that did.'),
    game: loc('Delivery is measured against what each site would have drawn that hour, so a site that is already low on a mild night has little to give.'),
    grid: loc('What providers win in your tender counts as room in the town for the winter. Research into load forecasts makes each of those megawatts do a little more work.') },
  { id: 'prequal', group: loc('Markets'), title: loc('Prequalification'),
    text: loc('Before a resource may sell a reserve, the buyer tests that it responds fast enough, long enough and with the right measurement. The process takes weeks or months and must be repeated when the resource changes. It protects the system, and it is also a real barrier for small providers.'),
    game: loc('Newly signed assets and new batteries spend a waiting period in testing before they earn, shown as a progress bar in Assets.'),
    grid: loc('Providers test their customers before they may bid, so a town you want to buy in should be prepared a year or so ahead.') },
  { id: 'stacking', group: loc('Markets'), title: loc('Value stacking'), slug: 'the-swedish-bess-business-case-revenue-stacking-and-the-fcr-saturation-problem',
    text: loc('Value stacking means using the same asset for several services, either at different times or at once where the rules allow. A battery might hold a reserve at night, trim a peak in the morning and trade in the evening. The skill lies in not promising the same megawatt twice.'),
    game: loc('Each asset group serves one product at a time, so stacking here means moving groups between products as seasons and prices change.'),
    grid: loc('The same freezer can serve you, Riksnätet and a trader, but not in the same hour. You are one of several buyers.') },
  { id: 'saturation', group: loc('Markets'), title: loc('Saturated reserve markets'), slug: 'the-swedish-bess-business-case-revenue-stacking-and-the-fcr-saturation-problem',
    text: loc('The system operator needs a fixed amount of each reserve. When more batteries qualify than the need can absorb, prices fall quickly, as happened in the Nordic frequency markets in the mid 2020s. A business case built on early prices can fail a few years later.'),
    game: loc('As you and your rivals add megawatts to the same reserve, accepted prices fall, which is why late batteries pay back more slowly.'),
    grid: loc('When Riksnätet\'s reserves fill up and pay less, more flexibility is left for your towns.') },
  { id: 'zones', group: loc('Markets'), title: loc('Price zones'), slug: 'bidding-areas',
    text: loc('A country can be divided into bidding areas, each with its own wholesale price. When the lines between areas are full, prices part: low where power is plentiful and high where it is scarce. The gap is a signal of where flexibility and new production are most useful.'),
    game: loc('The region is split into price zones, and each zone\'s price moves with temperature and wind, as the Prices lens shows on the map.'),
    grid: loc('Your towns lie in two price zones. It makes no difference to your income, which follows the regulator\'s cap.') },
  { id: 'fatigue', group: loc('Running the company'), title: loc('Customer fatigue'), slug: 'swedish-household-demand-response-consumer-adoption-and-barriers',
    text: loc('Customers accept being steered as long as it is rare and they do not notice. Frequent calls, a cold building or spoiled goods wear down goodwill, and a customer who feels badly paid will listen to a competing offer. Interest in taking part is much wider than actual participation, mostly because it is made hard.'),
    game: loc('Customers that are called often tire and listen to a rival\'s offer, and you get a chance to negotiate before they leave.'),
    grid: loc('Customers on flexible agreements are cut first, and only on overloaded evenings. A town that is always overloaded needs a larger transformer.') },
  { id: 'research', group: loc('Running the company'), title: loc('Research and general availability'),
    text: loc('New control methods start as costly in-house development and later become something anyone can buy. An early mover pays more and gains a few years of advantage. A late mover gets the same tool cheaply once it is standard.'),
    game: loc('Each tool in Research can be developed from a certain year, and from a later year it becomes standard for every company at no cost.'),
    grid: loc('There are twelve projects, from remote-controlled switches to energy hubs, and room for seven of them, so pick the ones that suit how you run the grid. Consultants run one at a time; people on your task force lead those in their own row beside them.') },
  { id: 'reforms', group: loc('Running the company'), title: loc('Reforms'), slug: 'electricity-market-design-reform-2024',
    text: loc('Flexibility markets exist because rules allow them. Over the past decade, European rules have given aggregators the right to take part, told grid companies to consider flexibility before building, and opened reserves to new kinds of resources. Each change created a market that was not there the year before.'),
    game: loc('Reforms arrive around an expected year, earlier or later in each game and moved further by lobbying, and open new markets, and the annual report tells you when one has taken effect.'),
    grid: loc('Two dates matter most to you: the year local flexibility opens for every town, and 2021, when the regulator begins to cover what you pay for it. You can lobby for a reward on top.') },
  { id: 'ncdr', group: loc('Running the company'), title: loc('Common rules for demand response'), slug: 'network-code-on-demand-response',
    text: loc('A European network code on demand response is being written to give local flexibility markets common rules for registration, prequalification, baselines and settlement. Its aim is that a provider can enter a new market without learning a new rulebook each time. Until it applies, every market has its own terms.'),
    game: loc('The different waiting times and terms in each market reflect this patchwork.'),
    grid: loc('Shared rules make it easier for providers from elsewhere to bid in your towns. In the game they are part of why the local market opens when it does.') },
];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** The in-game encyclopedia: a modal with a searchable topic list and one entry at a time. */
export function createGuide(isGrid: () => boolean): { open(topic?: string): void; close(): void; toggle(): void; isOpen(): boolean } {
  const el = document.createElement('div'); el.id = 'guide'; document.body.appendChild(el);
  let current = TOPICS[0].id; let query = '';
  el.innerHTML = loc`<div class="sheet" role="dialog" aria-label="Encyclopedia"><aside><h2>Encyclopedia</h2><input type="search" placeholder="Search topics" aria-label="Search topics"><nav></nav></aside><article></article><button class="x" aria-label="Close" title="Close (Esc)">×</button></div>`;
  const nav = el.querySelector('nav')!; const article = el.querySelector('article')!; const input = el.querySelector('input')!;

  const inGame = (t: Topic): string => (isGrid() ? t.grid : t.game);
  const matches = () => { const q = query.trim().toLowerCase(); return q ? TOPICS.filter((t) => (t.title + ' ' + t.text + ' ' + inGame(t)).toLowerCase().includes(q)) : TOPICS; };
  function paintList(): void {
    const list = matches(); let group = '';
    nav.innerHTML = list.length ? list.map((t) => `${t.group !== group ? `<h3>${esc(group = t.group)}</h3>` : ''}<button data-topic="${t.id}"${t.id === current ? ' class="on"' : ''}>${esc(t.title)}</button>`).join('') : loc('<p class="none">No topic matches.</p>');
  }
  function paintEntry(): void {
    const t = TOPICS.find((x) => x.id === current) ?? TOPICS[0];
    article.innerHTML = loc`<small>${esc(t.group)}</small><h1>${esc(t.title)}</h1><p>${esc(t.text)}</p><p class="game"><b>In the game:</b> ${esc(inGame(t))}</p>${t.slug ? loc`<p class="more"><a href="${WIKI}${t.slug}" target="_blank" rel="noopener">Read more on flex-wiki ↗</a></p>` : ''}`;
    article.scrollTop = 0;
  }
  const show = (id: string) => { current = id; paintList(); paintEntry(); };

  nav.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-topic]'); if (b) show(b.dataset.topic!); });
  input.addEventListener('input', () => { query = input.value; const list = matches(); if (list.length && !list.some((t) => t.id === current)) current = list[0].id; paintList(); paintEntry(); });
  input.addEventListener('keydown', (e) => { if (e.code === 'Space') e.stopPropagation(); });
  el.addEventListener('pointerdown', (e) => { if (e.target === el || (e.target as HTMLElement).closest('.x')) api.close(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && api.isOpen()) { e.stopPropagation(); api.close(); } }, true);

  const api = {
    open(topic?: string): void {
      const hit = topic ? TOPICS.find((t) => t.id === topic || t.slug === topic || t.title.toLowerCase() === topic.toLowerCase()) : undefined;
      if (hit) { query = ''; input.value = ''; current = hit.id; }
      paintList(); paintEntry(); el.classList.add('open'); nav.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    },
    close(): void { el.classList.remove('open'); },
    toggle(): void { if (api.isOpen()) api.close(); else api.open(); },
    isOpen: () => el.classList.contains('open'),
  };
  return api;
}
