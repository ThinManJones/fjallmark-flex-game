// Headless hourly simulation of the Fjällmark MVP region. No rendering, no browser APIs.
import { Rng } from './rng.ts';
import * as D from './data.ts';
import type { AssetType } from './data.ts';

export type Action =
  | { type: 'recruit'; town: string; asset: Exclude<AssetType, 'battery'>; count: number }
  | { type: 'buyBattery'; town: string; count: number }
  | { type: 'setStaff'; staff: number };

export type Bot = (sim: Simulation, me: Company) => Action[];

export const LEDGER_KEYS = ['winter', 'tariff', 'fast', 'local', 'arbitrage', 'penalties', 'staff', 'overhead', 'upkeep', 'interest', 'recruit', 'capex'] as const;
export type LedgerKey = (typeof LEDGER_KEYS)[number];
export type Ledger = Record<LedgerKey, number>;
const emptyLedger = (): Ledger => Object.fromEntries(LEDGER_KEYS.map((k) => [k, 0])) as Ledger;

export interface Company {
  id: string; name: string; cash: number; staff: number; startYear: number;
  holdings: Record<string, Record<AssetType, number>>;
  ledger: Record<number, Ledger>;
  cashAtYearEnd: Record<number, number>;
  fatigue: Record<AssetType, number>;
  recruitsThisMonth: number; monthsBelow: number; bankrupt: boolean; bankruptAt?: string;
  bot?: Bot;
}
export interface CompanyInit { id: string; name: string; bot?: Bot; startYear?: number; cash?: number }

interface TownState {
  spec: D.TownSpec; limitMw: number; demandMw: number; seasonMaxLoading: number;
  marketOpen: boolean; needMw: number; alloc: Record<string, number>; budgetMwh: Record<string, number>;
  callsToday: number; activeNow: boolean; everOpen?: boolean; warnedYear?: number; unservedHoursYear: number; overloadHoursYear: number; reinforceYear?: number;
}
export interface YearStats {
  year: number; fastKrPerMwYear: number; fastSupplyMw: number; priceFM3: number; priceFM4: number;
  overloadHours: number; unservedHours: number; localMarkets: number; minTemp: number; disturbances: number; scarcityHours: number;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_START = MONTH_DAYS.map((_, i) => MONTH_DAYS.slice(0, i).reduce((a, b) => a + b, 0));
const HOURS_PER_YEAR = 8760;
const PROFILE = [0.72, 0.72, 0.72, 0.72, 0.72, 0.72, 0.85, 1, 1, 1, 0.92, 0.92, 0.92, 0.92, 0.92, 0.92, 1, 1, 1, 1, 0.88, 0.88, 0.88, 0.78];
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const WINTER_SEASON_HOURS = (31 + 31 + 28) * 24;
const LOCAL_SEASON_HOURS = (30 + 31 + 31 + 28 + 31) * 24;

export class Simulation {
  readonly rng: Rng;
  hour = 0;
  year = D.START_YEAR; month = 0; dayOfYear = 0; hourOfDay = 0;
  temp = 0; wind = 0.35; private tempNoise = 0; private windNoise = 0;
  price: Record<'FM3' | 'FM4', number> = { FM3: 0, FM4: 0 };
  private dayMin = { FM3: Infinity, FM4: Infinity }; private dayMax = { FM3: 0, FM4: 0 };
  fastPriceHour = 0; fastSupplyMw = 0;
  winterAlloc: Record<string, number> = {};
  private scarcityCallsToday = 0;
  companies: Company[] = [];
  towns: TownState[];
  stats: YearStats[] = [];
  /** Things worth telling the player, newest last. */
  events: { hour: number; date: string; kind: 'market' | 'grid' | 'company' | 'world'; text: string }[] = [];
  private say(kind: 'market' | 'grid' | 'company' | 'world', text: string): void { this.events.push({ hour: this.hour, date: this.dateLabel(), kind, text }); }
  private cur!: YearStats; private fastSupplySum = 0;

  constructor(opts: { seed: number; companies: CompanyInit[] }) {
    this.rng = new Rng(opts.seed);
    this.towns = D.TOWNS.map((spec) => ({ spec, limitMw: spec.limitMw, demandMw: 0, seasonMaxLoading: 0, marketOpen: false, needMw: 0, alloc: {}, budgetMwh: {}, callsToday: 0, activeNow: false, unservedHoursYear: 0, overloadHoursYear: 0 }));
    for (const c of opts.companies) {
      this.companies.push({
        id: c.id, name: c.name, cash: c.cash ?? D.FINANCE.startCash, staff: D.FINANCE.founders, startYear: c.startYear ?? D.START_YEAR,
        holdings: Object.fromEntries(D.TOWNS.map((t) => [t.id, { industry: 0, freezer: 0, heatpump: 0, ev: 0, battery: 0 }])),
        ledger: {}, cashAtYearEnd: {}, fatigue: { industry: 0, freezer: 0, heatpump: 0, ev: 0, battery: 0 },
        recruitsThisMonth: 0, monthsBelow: 0, bankrupt: false, bot: c.bot,
      });
    }
    this.newYearStats();
    this.say('world', 'January 2012. Meters are read monthly, dispatch is done by phone, and hydro plants keep the frequency.');
  }

  // ---------- public helpers (also used by bots and, later, the interface) ----------
  get finished(): boolean { return this.year > D.END_YEAR; }
  active(c: Company): boolean { return !c.bankrupt && this.year >= c.startYear; }
  company(id: string): Company { return this.companies.find((c) => c.id === id)!; }
  count(c: Company, asset: AssetType): number { return D.TOWNS.reduce((n, t) => n + c.holdings[t.id][asset], 0); }
  sites(c: Company): number { return D.ASSET_TYPES.reduce((n, a) => n + this.count(c, a), 0); }
  totalMw(c: Company): number { return D.ASSET_TYPES.reduce((n, a) => n + this.count(c, a) * D.ASSETS[a].mw, 0); }
  staffRequired(c: Company): number { return D.FINANCE.founders + Math.floor(this.sites(c) / D.FINANCE.sitesPerStaff) + Math.floor(this.totalMw(c) / D.FINANCE.mwPerStaff); }
  freeSites(townId: string, asset: Exclude<AssetType, 'battery'>): number {
    const spec = D.TOWNS.find((t) => t.id === townId)!;
    return spec.sites[asset] - this.companies.reduce((n, c) => n + c.holdings[townId][asset], 0);
  }
  town(id: string): TownState { return this.towns.find((t) => t.spec.id === id)!; }
  /** What one MW in the fast reserve earned over the last full year, kr. */
  lastFastKrPerMwYear(): number { return this.stats.length ? this.stats[this.stats.length - 1].fastKrPerMwYear : 0; }
  dateLabel(): string { return `${this.year}-${String(this.month + 1).padStart(2, '0')}`; }

  act(c: Company, a: Action): boolean {
    if (!this.active(c)) return false;
    if (a.type === 'setStaff') { c.staff = Math.max(D.FINANCE.founders, Math.round(a.staff)); return true; }
    const cap = c.staff * D.FINANCE.recruitsPerStaffPerMonth;
    if (a.type === 'recruit') {
      const spec = D.ASSETS[a.asset];
      const n = Math.min(a.count, this.freeSites(a.town, a.asset), cap - c.recruitsThisMonth);
      if (this.year < spec.firstYear || n <= 0) return false;
      const cost = n * spec.recruitCost;
      if (c.cash - cost < -D.FINANCE.creditLimit) return false;
      c.cash -= cost; this.book(c, 'recruit', -cost); c.holdings[a.town][a.asset] += n; c.recruitsThisMonth += n; return true;
    }
    if (this.year < D.ASSETS.battery.firstYear || a.count <= 0) return false;
    const cost = a.count * D.batteryCapex(this.year);
    if (c.cash - cost < -D.FINANCE.creditLimit) return false;
    c.cash -= cost; this.book(c, 'capex', -cost); c.holdings[a.town].battery += a.count;
    this.say('company', `${c.name} installs ${a.count === 1 ? 'a grid battery' : a.count + ' grid batteries'} in ${this.town(a.town).spec.name}.`);
    return true;
  }

  run(): this { while (!this.finished) this.step(); return this; }

  // ---------- one hour ----------
  step(): void {
    const hoy = this.hour % HOURS_PER_YEAR;
    this.year = D.START_YEAR + Math.floor(this.hour / HOURS_PER_YEAR);
    if (this.finished) return;
    this.dayOfYear = Math.floor(hoy / 24); this.hourOfDay = hoy % 24;
    this.month = MONTH_START.findLastIndex((s) => this.dayOfYear >= s);
    const dayOfMonth = this.dayOfYear - MONTH_START[this.month];
    if (this.hourOfDay === 0 && dayOfMonth === 0) this.monthStart();
    if (this.hourOfDay === 0) this.dayStart();

    this.weather();
    this.demandAndPrices();
    this.fastReserve();
    this.winterReserve();
    this.localMarkets();

    if (this.hourOfDay === 23) {
      this.dayEnd();
      if (dayOfMonth === MONTH_DAYS[this.month] - 1) { this.monthEnd(); if (this.month === 11) this.yearEnd(); }
    }
    this.hour++;
    if (this.hour % HOURS_PER_YEAR === 0) this.year = D.START_YEAR + this.hour / HOURS_PER_YEAR;
  }

  private book(c: Company, key: LedgerKey, amount: number): void { (c.ledger[this.year] ??= emptyLedger())[key] += amount; }
  private pay(c: Company, key: LedgerKey, amount: number): void { c.cash += amount; this.book(c, key, amount); }
  private reliability(c: Company, asset: AssetType): number {
    const base = D.ASSETS[asset].reliability[this.year < 2017 ? 0 : 1];
    const missing = Math.max(0, this.staffRequired(c) - c.staff);
    return clamp(base * (1 - 0.1 * missing), 0, 1);
  }
  /** Share of a called MW that fails to show up this time. Mean is (1 - reliability). */
  private shortfall(c: Company, asset: AssetType): number { return clamp((1 - this.reliability(c, asset)) * this.rng.next() * 2, 0, 1); }

  private monthStart(): void {
    for (const c of this.companies) c.recruitsThisMonth = 0;
    if (this.hour === 0 || this.month === 10) this.runWinterTender();
    if (this.month === 0 && this.year === D.FAST_RESERVE_OPENS) this.say('market', 'Riksnätet opens the fast frequency reserve to batteries and aggregated loads.');
    if (this.month === 0 && this.year === D.LOCAL_MARKET.opens) this.say('market', 'Grid companies may now buy local flexibility where transformers run hot.');
    if (this.month === 10) this.runLocalTenders();
    if (this.month === 3) for (const t of this.towns) { t.marketOpen = false; t.alloc = {}; }
    if (this.month === 0) for (const t of this.towns) if (t.reinforceYear === this.year) { t.limitMw *= D.DSO.reinforceFactor; t.reinforceYear = undefined; t.seasonMaxLoading = 0; this.say('grid', `The new transformer in ${t.spec.name} is energised. Capacity is up 30%.`); }
    for (const c of this.companies) if (this.active(c) && c.bot) for (const a of c.bot(this, c)) this.act(c, a);
  }

  private dayStart(): void {
    this.dayMin = { FM3: Infinity, FM4: Infinity }; this.dayMax = { FM3: 0, FM4: 0 }; this.scarcityCallsToday = 0;
    for (const t of this.towns) {
      t.callsToday = 0;
      if (!t.marketOpen) continue;
      for (const c of this.companies) {
        const alloc = t.alloc[c.id] ?? 0; if (!alloc) continue;
        const { mw, mwh } = this.localCapacity(c, t);
        t.budgetMwh[c.id] = mw > 0 ? mwh * Math.min(1, alloc / mw) : 0;
      }
    }
  }

  private weather(): void {
    this.tempNoise = 0.992 * this.tempNoise + 0.5 * this.rng.normal();
    this.windNoise = 0.98 * this.windNoise + 0.2 * this.rng.normal();
    const seasonal = 6 - 11 * Math.cos((2 * Math.PI * (this.dayOfYear - 15)) / 365);
    const daily = 2.5 * Math.cos((2 * Math.PI * (this.hourOfDay - 15)) / 24);
    this.temp = seasonal + daily + this.tempNoise;
    this.wind = clamp(0.35 + 0.2 * this.windNoise, 0, 1);
    if (this.temp < this.cur.minTemp) this.cur.minTemp = this.temp;
  }

  loadRatio: Record<'FM3' | 'FM4', number> = { FM3: 0, FM4: 0 };
  private demandAndPrices(): void {
    const years = this.year - D.START_YEAR;
    const weekend = Math.floor(this.hour / 24) % 7 >= 5 ? 0.94 : 1;
    const tf = 0.55 + 0.45 * clamp((17 - this.temp) / 37, 0, 1.25);
    const sum = { FM3: 0, FM4: 0 }; const design = { FM3: 0, FM4: 0 };
    for (const t of this.towns) {
      // The DSO stops connecting new load once the design peak passes the transformer limit by a margin (connection queue).
      const grown = Math.min(t.spec.peakMw * Math.pow(1 + t.spec.growth, years), t.limitMw * D.DSO.connectionCapOverLimit);
      t.demandMw = grown * tf * PROFILE[this.hourOfDay] * weekend * (1 + 0.02 * this.rng.normal());
      sum[t.spec.zone] += t.demandMw; design[t.spec.zone] += grown;
      const loading = t.demandMw / t.limitMw;
      if (loading > t.seasonMaxLoading) t.seasonMaxLoading = loading;
    }
    for (const z of ['FM3', 'FM4'] as const) {
      const r = (this.loadRatio[z] = sum[z] / design[z]);
      let p = D.priceLevel(this.year) * (0.45 + 1.5 * r ** 3) * (1.25 - 0.5 * this.wind);
      if (z === 'FM4') p *= 1 + (this.year >= 2020 ? 0.25 * r : 0.05);
      if (r > 0.92) p *= 1 + (r - 0.92) * 12;
      this.price[z] = p;
      this.dayMin[z] = Math.min(this.dayMin[z], p); this.dayMax[z] = Math.max(this.dayMax[z], p);
    }
    this.cur.priceFM3 += this.price.FM3 / HOURS_PER_YEAR; this.cur.priceFM4 += this.price.FM4 / HOURS_PER_YEAR;
  }

  /** Fast-reserve MW by asset type for one company right now (assets busy in a local call are left out). */
  private fastMwByType(c: Company): Record<AssetType, number> {
    const out: Record<AssetType, number> = { industry: 0, freezer: 0, heatpump: 0, ev: 0, battery: 0 };
    for (const t of this.towns) {
      if (t.activeNow && (t.alloc[c.id] ?? 0) > 0) continue;
      for (const a of D.ASSET_TYPES) {
        const s = D.ASSETS[a]; const n = c.holdings[t.spec.id][a];
        if (!n || !s.fastFactor || this.year < s.fastFromYear) continue;
        if (s.winterOnly && this.temp > 10) continue;
        out[a] += n * s.mw * s.fastFactor;
      }
    }
    return out;
  }

  private fastReserve(): void {
    this.fastPriceHour = 0; this.fastSupplyMw = 0;
    if (this.year < D.FAST_RESERVE_OPENS) return;
    const offers = this.companies.filter((c) => this.active(c)).map((c) => ({ c, by: this.fastMwByType(c) }));
    let supply = D.backgroundFastSupply(this.year);
    for (const o of offers) for (const a of D.ASSET_TYPES) supply += o.by[a];
    const sat = Math.pow(Math.min(1, D.FAST_RESERVE_NEED_MW / supply), D.FAST_SATURATION_EXPONENT);
    const price = (this.fastPriceHour = (D.fastReserveBase(this.year) / HOURS_PER_YEAR) * sat);
    this.fastSupplyMw = supply; this.cur.fastKrPerMwYear += price; this.fastSupplySum += supply;
    const disturbance = this.rng.chance(D.DISTURBANCES_PER_YEAR / HOURS_PER_YEAR);
    if (disturbance) this.cur.disturbances++;
    for (const o of offers) for (const a of D.ASSET_TYPES) {
      const mw = o.by[a]; if (!mw) continue;
      this.pay(o.c, 'fast', mw * price * D.ASSETS[a].share);
      if (disturbance) this.pay(o.c, 'penalties', -mw * this.shortfall(o.c, a) * price * D.FAST_PENALTY_HOURS);
    }
  }

  private industryMw(c: Company): number { return this.count(c, 'industry') * D.ASSETS.industry.mw; }
  private runWinterTender(): void {
    const offers = this.companies.filter((c) => this.active(c)).map((c) => ({ c, mw: this.industryMw(c) }));
    const total = offers.reduce((n, o) => n + o.mw, 0);
    const f = total > 0 ? Math.min(1, D.WINTER_RESERVE.mwBought / total) : 0;
    this.winterAlloc = Object.fromEntries(offers.map((o) => [o.c.id, o.mw * f]));
    if (total > 0) this.say('market', `Winter peak reserve tender: ${total.toFixed(0)} MW offered for ${D.WINTER_RESERVE.mwBought} MW. ` + offers.filter((o) => o.mw > 0).map((o) => `${o.c.name} wins ${(o.mw * f).toFixed(1)} MW`).join(', ') + '.');
  }
  private winterReserve(): void {
    if (!(this.month === 11 || this.month <= 1)) return;
    const W = D.WINTER_RESERVE; const share = D.ASSETS.industry.share;
    const scarcity = this.loadRatio.FM4 > W.scarcityLoadRatio && this.scarcityCallsToday < 4;
    if (scarcity) { this.scarcityCallsToday++; this.cur.scarcityHours++; }
    for (const c of this.companies) {
      if (!this.active(c)) continue;
      const mw = Math.min(this.winterAlloc[c.id] ?? 0, this.industryMw(c)); if (!mw) continue;
      this.pay(c, 'winter', (mw * W.krPerMwSeason * share) / WINTER_SEASON_HOURS);
      if (scarcity) {
        const miss = mw * this.shortfall(c, 'industry');
        this.pay(c, 'winter', (mw - miss) * W.activationKrPerMwh * share);
        this.pay(c, 'penalties', -miss * W.penaltyKrPerMwh);
        c.fatigue.industry++;
      }
    }
  }

  /** Local MW, one-day energy and blended revenue share a company can put behind one town's transformer. */
  private localCapacity(c: Company, t: TownState): { mw: number; mwh: number; share: number; rel: number } {
    let mw = 0, mwh = 0, sh = 0, rel = 0;
    for (const a of D.ASSET_TYPES) {
      const s = D.ASSETS[a]; const n = c.holdings[t.spec.id][a];
      if (!n) continue;
      const m = n * s.mw; mw += m; mwh += m * s.hours; sh += m * s.share; rel += m * this.reliability(c, a);
    }
    return { mw, mwh, share: mw ? sh / mw : 0, rel: mw ? rel / mw : 1 };
  }
  private runLocalTenders(): void {
    for (const t of this.towns) {
      const was = t.marketOpen || t.everOpen;
      t.marketOpen = this.year >= D.LOCAL_MARKET.opens && t.seasonMaxLoading > D.LOCAL_MARKET.openAboveLoading;
      if (t.marketOpen && !was) this.say('market', `A local flexibility market opens in ${t.spec.name} for the winter.`);
      if (t.marketOpen) t.everOpen = true;
      t.alloc = {}; t.needMw = 0;
      if (t.marketOpen) {
        t.needMw = Math.max(1, (t.seasonMaxLoading - D.LOCAL_MARKET.openAboveLoading) * t.limitMw * 1.2);
        const offers = this.companies.filter((c) => this.active(c)).map((c) => ({ c, mw: this.localCapacity(c, t).mw }));
        const total = offers.reduce((n, o) => n + o.mw, 0);
        const f = total > 0 ? Math.min(1, t.needMw / total) : 0;
        for (const o of offers) if (o.mw > 0) t.alloc[o.c.id] = o.mw * f;
      }
      t.seasonMaxLoading = 0;
    }
  }
  private localMarkets(): void {
    const L = D.LOCAL_MARKET;
    for (const t of this.towns) {
      t.activeNow = false;
      const overload = t.demandMw - t.limitMw;
      if (overload > 0) {
        t.overloadHoursYear++; this.cur.overloadHours++;
        if (t.warnedYear !== this.year) { t.warnedYear = this.year; this.say('grid', `The transformer in ${t.spec.name} is overloaded at ${this.temp.toFixed(0)} °C.`); }
      }
      if (!t.marketOpen) { if (overload > 0) { t.unservedHoursYear++; this.cur.unservedHours++; } continue; }
      const parts = this.companies.filter((c) => this.active(c) && (t.alloc[c.id] ?? 0) > 0)
        .map((c) => { const cap = this.localCapacity(c, t); return { c, cap, alloc: Math.min(t.alloc[c.id], cap.mw) }; });
      const totalAlloc = parts.reduce((n, p) => n + p.alloc, 0);
      for (const p of parts) this.pay(p.c, 'local', (p.alloc * L.krPerMwSeason * p.cap.share) / LOCAL_SEASON_HOURS);
      if (overload <= 0) continue;
      let delivered = 0;
      if (totalAlloc > 0 && t.callsToday < L.maxCallHoursPerDay) {
        t.callsToday++; t.activeNow = true;
        const called = Math.min(overload, totalAlloc);
        const price = t.spec.hotspot ? L.hotspotActivationKrPerMwh : L.activationKrPerMwh;
        for (const p of parts) {
          const want = (called * p.alloc) / totalAlloc;
          const miss = clamp((1 - p.cap.rel) * this.rng.next() * 2, 0, 1);
          const got = Math.min(want, t.budgetMwh[p.c.id] ?? 0) * (1 - miss);
          t.budgetMwh[p.c.id] = (t.budgetMwh[p.c.id] ?? 0) - got; delivered += got;
          this.pay(p.c, 'local', got * price * p.cap.share);
          this.pay(p.c, 'penalties', -(want - got) * L.penaltyKrPerMwh);
          for (const a of D.ASSET_TYPES) if (p.c.holdings[t.spec.id][a]) p.c.fatigue[a]++;
        }
      }
      if (overload - delivered > 0.05) { t.unservedHoursYear++; this.cur.unservedHours++; }
    }
  }

  private dayEnd(): void {
    for (const c of this.companies) {
      if (!this.active(c)) continue;
      for (const z of ['FM3', 'FM4'] as const) {
        const n = this.towns.filter((t) => t.spec.zone === z).reduce((s, t) => s + c.holdings[t.spec.id].battery, 0);
        if (n) this.pay(c, 'arbitrage', n * Math.max(0, this.dayMax[z] * 0.9 - this.dayMin[z]) * 0.5);
      }
    }
  }

  private monthEnd(): void {
    const F = D.FINANCE;
    for (const c of this.companies) {
      if (!this.active(c)) continue;
      let tariffMw = 0;
      for (const a of D.ASSET_TYPES) if (D.ASSETS[a].tariffService) tariffMw += this.count(c, a) * D.ASSETS[a].mw * D.ASSETS[a].share;
      this.pay(c, 'tariff', (tariffMw * D.TARIFF_SAVING_KR_PER_MW_YEAR) / 12);
      this.pay(c, 'staff', (-c.staff * F.staffCostPerYear) / 12);
      this.pay(c, 'overhead', -F.overheadPerYear / 12);
      this.pay(c, 'upkeep', (-this.count(c, 'battery') * D.BATTERY_UPKEEP) / 12);
      if (c.cash < 0) this.pay(c, 'interest', (c.cash * F.interest) / 12);
      for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) {
        if (a === 'battery') continue;
        const p = D.CHURN.basePerMonth + D.CHURN.perActivationHour * c.fatigue[a];
        let n = c.holdings[t.id][a];
        for (let i = c.holdings[t.id][a]; i > 0; i--) if (this.rng.chance(p)) n--;
        c.holdings[t.id][a] = n;
      }
      for (const a of D.ASSET_TYPES) c.fatigue[a] = 0;
      c.monthsBelow = c.cash < -F.creditLimit ? c.monthsBelow + 1 : 0;
      if (c.monthsBelow >= F.monthsBelowLimitToBankrupt) {
        c.bankrupt = true; c.bankruptAt = this.dateLabel(); this.say('company', `${c.name} is declared bankrupt.`);
        for (const t of D.TOWNS) for (const a of D.ASSET_TYPES) c.holdings[t.id][a] = 0;
      }
    }
  }

  private newYearStats(): void {
    this.cur = { year: this.year, fastKrPerMwYear: 0, fastSupplyMw: 0, priceFM3: 0, priceFM4: 0, overloadHours: 0, unservedHours: 0, localMarkets: 0, minTemp: 99, disturbances: 0, scarcityHours: 0 };
    this.fastSupplySum = 0;
  }
  private yearEnd(): void {
    this.cur.fastSupplyMw = this.fastSupplySum / HOURS_PER_YEAR;
    this.cur.localMarkets = this.towns.filter((t) => t.marketOpen).length;
    this.stats.push(this.cur);
    for (const c of this.companies) c.cashAtYearEnd[this.year] = c.cash;
    this.say('world', `${this.year} closes. Coldest hour ${this.cur.minTemp.toFixed(0)} °C, ${this.cur.overloadHours} transformer overload hours in the region.`);
    for (const t of this.towns) {
      if (t.unservedHoursYear > D.DSO.reinforceAfterUnservedHours && !t.reinforceYear) { t.reinforceYear = this.year + 1 + D.DSO.reinforceLeadYears; this.say('grid', `The grid company orders a new transformer for ${t.spec.name}, ready in ${t.reinforceYear}.`); }
      t.unservedHoursYear = 0; t.overloadHoursYear = 0;
    }
    this.year++; this.newYearStats(); this.cur.year = this.year;
  }
}
