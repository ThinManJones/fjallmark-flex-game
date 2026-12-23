// The research window's "Today" line: what a technology would touch in the company as it stands, so a price can be weighed against something.
import * as D from './data.ts';
import type { Company, Simulation } from './sim.ts';

const LOADS: D.AssetType[] = ['freezer', 'heatpump', 'ev'];
const kr = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mkr` : `${Math.round(n / 1000)} kkr`);
const mw = (n: number): string => `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10} MW`;

/** Megawatts of loads (not batteries) a company has in the given products. */
const loadsIn = (c: Company, products: string[]): number => D.TOWNS.reduce((n, t) => n + D.ASSET_TYPES.reduce((m, a) => m + (a !== 'battery' && products.includes(c.assign[t.id][a]) ? c.holdings[t.id][a] * D.ASSETS[a].mw : 0), 0), 0);

export function labFact(sim: Simulation, c: Company, id: D.ResearchId): string {
  const last = c.ledger[sim.year - 1]; const count = (list: D.AssetType[]) => list.reduce((n, a) => n + sim.count(c, a), 0);
  switch (id) {
    case 'metering': { const p = -(last?.penalties ?? 0); return p >= 500 ? `You paid ${kr(p)} in penalties last year` : 'You paid no penalties last year'; }
    case 'forecasting': { const p = (last?.winter ?? 0) + (last?.local ?? 0); return p >= 500 ? `${kr(p)} of last year's pay was at risk` : 'No season\'s pay at risk last year'; }
    case 'platform': {
      const need = sim.staffRequired(c); const then = D.FINANCE.founders + Math.floor(sim.sites(c) / (D.FINANCE.sitesPerStaff * 2)) + Math.floor(sim.totalMw(c) / (D.FINANCE.mwPerStaff * 2));
      return then < need ? `You need ${need} people, with it ${then}` : 'Your founders manage without it';
    }
    case 'fastPrequal': { const n = count(LOADS); return n ? `${n} of your sites could join` : 'You have none of these sites yet'; }
    case 'onboarding': { const n = c.pipeline.filter((p) => p.asset !== 'battery').reduce((m, p) => m + p.count, 0); return n ? `${n} new ${n === 1 ? 'customer is' : 'customers are'} waiting to start` : 'No new customers waiting right now'; }
    case 'trading': { const n = count(['battery']); const m = loadsIn(c, [...D.PRODUCTS]); return n || m ? `You run ${n ? `${mw(n * D.MODULE_MW)} of batteries` : 'no batteries'}${m ? `, ${mw(m)} of sites` : ''}` : 'You have nothing to trade with yet'; }
    case 'optimizer': { const m = loadsIn(c, ['fast', 'local', 'conditional']); return m ? `${mw(m)} of yours would earn both` : 'None of your sites serve these yet'; }
    case 'cloud': { const n = count(D.CLOUD.assets); return n ? `You have signed ${n} of these so far` : 'You have signed none of these yet'; }
    case 'twoWay': { const p = last?.fast ?? 0; return p >= 500 ? `The reserve paid you ${kr(p)} last year` : 'The reserve paid you nothing last year'; }
    default: return '';
  }
}
