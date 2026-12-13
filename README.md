# Fjällmark flexibility tycoon

A browser strategy sim about electricity flexibility in a fictional Nordic country. FSP role, one region, 2012 to 2026. The simulation is pure TypeScript with no browser code and is deterministic from a seed. The map is drawn with PixiJS and reads snapshots from the simulation running in a Web Worker.

## Run

    npm install
    npm run dev                         # the map in a browser
    npm run build                       # static site in dist/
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
- `src/app/`: the browser app. `worker.ts` runs the simulation, `terrain.ts` paints the land, `mapview.ts` draws the grid and lenses, `main.ts` wires the panels.

In the map prototype the player company is run by one of the scripted strategies; there are no player controls yet. Loading shown on the transmission backbone is indicative, because flows between hubs are not simulated.

## What is modelled

- Temperature-driven demand per town with yearly growth, capped where the DSO stops new connections.
- Transformer loading per town. Overloads open a local flexibility market the following November. Many unserved hours trigger a reinforcement four years later.
- Fast frequency reserve from 2017 with a price that falls as supply passes the need.
- Winter peak reserve tender for industrial loads, tariff savings service, battery price arbitrage.
- Delivery reliability, penalties, customer churn, staffing, loans and bankruptcy.

## Not yet modelled

Line flows between towns and hubs, research, manual bidding, player-set revenue shares, rivals poaching customers directly, events and news.
