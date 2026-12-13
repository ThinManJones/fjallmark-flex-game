# Flexnet simulation (headless)

The hourly simulation core for the Fjällmark flexibility tycoon game. Pure TypeScript, no browser or rendering code, deterministic from a seed. FSP role, one region, 2012 to 2026.

## Run

    npm install
    npm run sim -- 1 --detail careful   # seed 1, with a yearly ledger for one strategy
    npm test                            # 17 checks across three seeds
    npm run check                       # type check

Needs Node 22 or later.

## Layout

- `src/sim/data.ts`: the world (10 towns, 3 regional hubs, 2 price zones), asset types, market prices and finance rules. Values anchored in flex-wiki are marked WIKI; the rest are design assumptions.
- `src/sim/sim.ts`: the `Simulation` class. `step()` advances one hour: weather, demand, zone prices, fast reserve, winter peak reserve, local flexibility markets, then daily, monthly and yearly settlement.
- `src/sim/bots.ts`: scripted player strategies and the two computer rivals (Fjordflex, Voltbjörn).
- `src/sim/rng.ts`: seeded random numbers.
- `src/cli.ts`: runs every strategy and prints results.

## What is modelled

- Temperature-driven demand per town with yearly growth, capped where the DSO stops new connections.
- Transformer loading per town. Overloads open a local flexibility market the following November. Many unserved hours trigger a reinforcement four years later.
- Fast frequency reserve from 2017 with a price that falls as supply passes the need.
- Winter peak reserve tender for industrial loads, tariff savings service, battery price arbitrage.
- Delivery reliability, penalties, customer churn, staffing, loans and bankruptcy.

## Not yet modelled

Line flows between towns and hubs, research, manual bidding, player-set revenue shares, rivals poaching customers directly, events and news.
