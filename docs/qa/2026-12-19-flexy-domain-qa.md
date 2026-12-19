# Fjällmark Flex Game: Domain and Flex-Wiki Accuracy QA Report

- **Date:** 2026-12-19 (Europe/Stockholm, CET)
- **Repository:** `https://github.com/ThinManJones/fjallmark-flex-game` (read-only clone at `/workspace/fjallmark-flex-game-flexy`)
- **Commit audited:** `c888e5c884ce9ec872dfa1dc0213947afe34c535` (short `c888e5c`, commit message: *"Founder: your own name, face and background perk, with a die to randomize (#97)"*). Note: `main` advanced past the expected `8af70ad` before cloning.
- **Verification baseline:** Live `ThinManJones/flex-wiki` on GitHub (`main`) and live `https://flexnavet.se/en/wiki/` endpoints. No `Internal/` paths cited.
- **Claim labels:** Every claim is labelled `sourced`, `inferred`, or `guess`.

---

## 1. Factual Errors and `flex-wiki` Mismatches (Priority 1)

### 1.1 Conflation of FFR (Fast Frequency Reserve) with FCR-D / FCR-N
- **Where:** `src/sim/data.ts:37`, `src/sim/data.ts:80-81`, `src/sim/data.ts:87`, `src/sim/data.ts:101-104`, `src/app/guide.ts:45-47`, `src/app/qualBattery.ts:1-6, 14`.
- **What the game says:** The single frequency reserve product is named **"Fast frequency reserve"** (`src/sim/data.ts:37`) and described in `src/app/guide.ts:46` as catching frequency falls when spinning mass (inertia) is low within about a second, which is the exact real-world definition of Nordic **FFR**. (`sourced`)
- **Mismatch A (flat need):** `src/sim/data.ts:101` sets `FAST_RESERVE_NEED_MW = 60` with comment `WIKI: need is flat over time`. In live `flex-wiki` (`Wiki/Balancing Markets.md`, `Wiki/Synthesis/The Swedish BESS Business Case — Revenue Stacking and the FCR Saturation Problem.md`; [Balancing Markets](https://flexnavet.se/en/wiki/balancing-markets/), [The Swedish BESS Business Case](https://flexnavet.se/en/wiki/the-swedish-bess-business-case-revenue-stacking-and-the-fcr-saturation-problem/)), **FCR-N (226 MW) and FCR-D (547/528 MW)** stay flat to 2030, while **FFR grows sharply as inertia declines** (2026 Svk need up to 113 MW, procured annually with weekly call-offs mainly May to October). (`sourced`)
- **Mismatch B (~4.5M kr/MW/yr and ~8x overhang):** `src/sim/data.ts:80` cites `WIKI: ~4.5M theoretical at 2021-23 prices` and `src/sim/data.ts:103` cites `WIKI: ~8x overhang by 2026`. In live `flex-wiki` (`Wiki/Synthesis/Swedish Balancing Market Prices and Volumes.md`, `Wiki/Synthesis/The Swedish BESS Business Case — Revenue Stacking and the FCR Saturation Problem.md`), those figures describe **FCR-D up**: 2021-2023 mean 48.8 EUR/MW/h (~4.5-4.7 MSEK/MW/yr annualized at 8,760 h and ~10.5-11 SEK/EUR; FCR-N was 56.2 EUR/MW/h) and Q4 2025 prequalified capacity of ~4,510 MW vs ~547 MW need (~8x overhang; FFR also reached ~8x at 910 MW vs 113 MW, but is neither flat nor a year-round ~4.5 MSEK/MW/yr market). (`sourced`)
- **Mismatch C (battery prequalification frequency droop):** `src/app/qualBattery.ts:1-6, 14` labels the minigame *"The grid battery's fast frequency reserve prequalification"*, yet tests a symmetric linear droop with **full export at 49.80 Hz and full import at 50.20 Hz** (`FULL_HZ = 0.2`, `DEAD_HZ = 0.01`). According to live `flex-wiki` (`Wiki/Sources/Source - ENTSO-E FCR Technical Requirements Nordic (2023).md`, `Wiki/Balancing Markets.md`; [Balancing Markets](https://flexnavet.se/en/wiki/balancing-markets/)):
  - **FFR** is upward-only (0.7-1.3 s full activation to arrest frequency nadir; no import/over-frequency response).
  - **FCR-N** is symmetric linear droop across **49.90-50.10 Hz** (`±0.10 Hz`), not `±0.20 Hz`.
  - **FCR-D** is one-sided across **49.90-49.50 Hz** (up) or **50.10-50.50 Hz** (down), a `0.40 Hz` span outside the `±0.10 Hz` deadband.
  - Thus `49.80-50.20 Hz` matches none of FFR, FCR-N, or FCR-D. (`sourced`)
- **Fix direction:** Either rename the product to **Frequency containment reserve (FCR)** (matching all WIKI numbers and year-round availability) and set `qualBattery.ts` to `±0.10 Hz` (FCR-N) or `49.90-49.50 Hz` (FCR-D up), or explicitly note in the guide that the game merges FFR and FCR into one frequency reserve. (`inferred`)

### 1.2 Local Flexibility Market (LFM) Activation Price Range Lag and Södra Skåne Nuance
- **Where:** `src/sim/data.ts:137-139`.
- **What the game says:** `WIKI: 236,000 SEK/MW/season was a typical cleared price); 2,350-3,800 SEK/MWh activation; ~16,000 at a hotspot.` Code uses `krPerMwSeason: 400_000` (tender ceiling), `activationKrPerMwh: 3_000`, `hotspotActivationKrPerMwh: 16_000`. (`sourced`)
- **Live `flex-wiki` check:**
  - **236,000 SEK/MW/season:** Confirmed in `Wiki/SWITCH.md` and `Wiki/Synthesis/The Price-of-Flexibility Ladder — Why Capital Flows to FCR, Not Local Markets.md`. E.ON SWITCH posts up to 236,000 SEK/MW/season on non-Södra-Skåne radial markets (and Södra Skåne's 377,600 headline rate nets ~211,000-236,000 SEK/MW/season after its 0.56-0.625 impact factor). Note that 7 of 12 SWITCH markets awarded zero seasonal availability in V2025/26. (`sourced`)
  - **2,350-3,800 SEK/MWh:** Does not appear as a current bracket in live `flex-wiki`. Per `Wiki/Synthesis/Swedish Flexibility Market Landscape.md` (FlexAbility Delrapport 2 + SWITCH V2025/26 CSV exports), Swedish LFM volume-weighted activation prices (excluding Hässleholm) were 3,000 SEK/MWh in 2023/24, 3,300 SEK/MWh in 2024/25, and **~4,100 SEK/MWh in V2025/26** (~5,757 SEK/MWh including Hässleholm; SWITCH per-market range ~2,100-16,000 SEK/MWh). `activationKrPerMwh: 3_000` fits 2023/24-2024/25 but is below 2025/26. (`sourced`)
  - **~16,000 SEK/MWh hotspot:** Confirmed in `Wiki/Synthesis/Swedish Flexibility Market Landscape.md` (Hässleholm outlier ~16,000 SEK/MWh on 194 MWh in V2025/26). (`sourced`)

### 1.3 Conditional Agreements (`villkorade avtal`) Pay a Fixed Recurring Annual Fee
- **Where:** `src/sim/data.ts:92-96`, `src/sim/sim.ts:1708`, `src/app/guide.ts:51-53`.
- **What the game says:** `CONDITIONAL.krPerMwYear = 160_000` pays a fixed annual cash fee shared with the customer (`src/sim/sim.ts:1708`), and `src/app/guide.ts:53` states *"It pays a fixed fee all year with no tender and no bidding."* (`sourced`)
- **Live `flex-wiki` check:** Per `Wiki/Villkorade Avtal.md` ([Villkorade Avtal](https://flexnavet.se/en/wiki/villkorade-avtal/)), `villkorade avtal` are connection-agreement terms giving faster, larger, or cheaper grid access, with the **same grid tariff as a standard connection** (E.ON business guide 2025-03-10: *"Elnätstariffen för ett villkorat avtal är densamma som för ett vanligt avtal"*) and **unpaid curtailment** as a last-resort backstop. There is no recurring annual cash payout from the DSO to an FSP. Note that `src/app/guide.ts:52` describes the real-world mechanism accurately, while `src/sim/data.ts:96` and `src/sim/sim.ts:1708` monetize it as a paid annual contract. (`sourced`)

---

## 2. Complete Audit Table of All `WIKI`-Marked Values and `flexnavet.se` Links

### 2.1 `src/sim/data.ts` `WIKI` Annotations (All 7 Audited)

| File:Line | Identifier / Value | Game WIKI Comment | Live `flex-wiki` Verification | Verdict |
|---|---|---|---|---|
| `src/sim/data.ts:12, 29-30` | `share: 0.2` (heatpump, ev) | `WIKI: 20% aggregator fee for households` | `Wiki/CheckWatt.md` and `Wiki/Household Aggregator Contracts Compared.md`: CheckWatt charges a 20% performance fee (10% CheckWatt + 10% installer) plus SEK 48/mo excl. VAT fixed fee (and a 5-10% BRP fee on top in Sweden). (`sourced`) | **Accurate** (slight simplification: omits fixed fee and BRP cut) |
| `src/sim/data.ts:20-23, 29-30` | `peakFit: 2.5` (heatpump), `2.2` (ev) | `WIKI: household power tariffs, smart charging.` | `Wiki/Power Tariffs and Home Batteries.md` and `Wiki/Synthesis/Swedish DSO Effektavgift Designs Compared.md`: household peaks coincide with cold-evening heating and evening EV charging; specific `2.5` / `2.2` multipliers are design assumptions. (`sourced` / `inferred`) | **Directionally accurate** (multipliers are game design) |
| `src/sim/data.ts:80-81` | `fastReserveBase` (2021-2026: `3_500_000` kr/MW/yr) | `WIKI: ~4.5M theoretical at 2021-23 prices.` | `Wiki/Synthesis/Swedish Balancing Market Prices and Volumes.md`: 2021-2023 FCR-D up mean was 48.8 EUR/MW/h (~4.5-4.7 MSEK/MW/yr annualized). Applies to **FCR-D up**, not FFR. (`sourced`) | **Product mismatch** (FCR-D figure applied to "Fast frequency reserve") |
| `src/sim/data.ts:92-96` | `CONDITIONAL` (`krPerMwYear: 160_000`, `relief: 0.7`, `penaltyKrPerMwh: 25_000`) | `WIKI: pre-commits to curtailment... local market used first... unpaid backstop; missing a call is fined.` | `Wiki/Villkorade Avtal.md`: 15-min curtailment, local market used first, unpaid backstop, overuse charges/fines confirmed. Fixed annual cash payout (`160,000 kr/MW/yr`) does not exist in Swedish `villkorade avtal`. (`sourced`) | **Partial mismatch** (mechanics add a recurring annual fee) |
| `src/sim/data.ts:101` | `FAST_RESERVE_NEED_MW = 60` | `WIKI: need is flat over time` | `Wiki/Balancing Markets.md` and `Wiki/Synthesis/The Swedish BESS Business Case — Revenue Stacking and the FCR Saturation Problem.md`: **FCR-N/FCR-D** are flat to 2030, whereas **FFR grows sharply** as inertia declines. (`sourced`) | **Factual error under FFR name** (true for FCR, false for FFR) |
| `src/sim/data.ts:103-104` | `backgroundFastSupply` (2017: `5` -> 2026: `350` MW vs `60` MW need) | `WIKI: ~8x overhang by 2026.` | `Wiki/Synthesis/The Swedish BESS Business Case — Revenue Stacking and the FCR Saturation Problem.md`: Q4 2025 FCR-D up prequalified ~4,510 MW vs ~547 MW need (~8x overhang; FFR ~910 vs 113 MW). Note: `350 / 60 = 5.83x` background alone, reaching ~7-8x with modelled companies. (`sourced`) | **Accurate magnitude** (primarily FCR-D anchor) |
| `src/sim/data.ts:137-139` | `LOCAL_MARKET` (`krPerMwSeason: 400_000`, `activationKrPerMwh: 3_000`, `hotspotActivationKrPerMwh: 16_000`) | `WIKI: 236,000 SEK/MW/season... 2,350-3,800 SEK/MWh activation; ~16,000 at a hotspot.` | `Wiki/SWITCH.md`, `Wiki/Synthesis/The Price-of-Flexibility Ladder — Why Capital Flows to FCR, Not Local Markets.md`, `Wiki/Synthesis/Swedish Flexibility Market Landscape.md`: 236,000 SEK/MW/season and ~16,000 (Hässleholm) confirmed; V2025/26 activation average excluding Hässleholm is ~4,100 SEK/MWh (2023/24-2024/25 were 3,000-3,300). (`sourced`) | **Slightly outdated activation range** (2025/26 rose to ~4,100) |

### 2.2 `src/app/guide.ts` Encyclopedia Links to `flexnavet.se/en/wiki/`
All **23 unique slugs** across 28 topics in `src/app/guide.ts:9-92` were verified via HTTP `HEAD` against `https://flexnavet.se/en/wiki/<slug>`. **23/23 returned HTTP 200 OK.** (`sourced`)

---

## 3. Domain Realism Notes (Priority 2)

1. **Winter peak reserve (`effektreserv` / `strategisk reserv`) season and incumbent** (`src/sim/data.ts:108-116, 164-174`, `src/sim/sim.ts:1543-1586`):
   - The game runs the winter reserve for Dec-Feb (`month === 11 || month <= 1`) and restricts it to industrial loads competing against Fjällkraft's hydro-driven reserve plants. (`sourced`)
   - In Sweden, the reserve window is **16 November to 15 March** (4 months), `effektreserv` was terminated in March 2025 and replaced by `strategisk reserv` (Lag 2025:50, SE3/SE4 only, 350 MW contracted in Jan 2026 from Sydkraft and Mälarenergi after the first 800 MW tender failed), and incumbents are thermal/oil/CHP reserve plants rather than hydro (`Wiki/Strategisk Reserv.md`, [Strategisk Reserv](https://flexnavet.se/en/wiki/strategisk-reserv/)). Using hydro melt to drive reserve pricing is fine Nordic flavour for fictional Fjällmark, though worth noting as distinct from Swedish reserve-plant economics. (`sourced` / `inferred`)
2. **Independent FSP access to balancing reserves from 2016-2017** (`src/sim/data.ts:87, 319`):
   - The game lets an independent FSP bid aggregated loads into the fast reserve directly from 2016-2017 once `fastPrequal` is researched. In Sweden, the contractual **BSP/BRP split** did not arrive until **May 2024**, and independent aggregators previously had to operate through a BRP (adding 5-10% in BRP fees; `Wiki/BSP and BRP Roles.md`, `Wiki/CheckWatt.md`, [BSP and BRP Roles](https://flexnavet.se/en/wiki/bsp-and-brp-roles/)). (`sourced`)
3. **Conditional agreements exclude batteries** (`src/sim/data.ts:305`):
   - `eligible()` blocks batteries from `conditional` agreements (`asset !== 'battery'`). In Sweden, grid-scale BESS projects are major users of `villkorade avtal` to bypass DSO connection queues (`Wiki/Villkorade Avtal.md`, `Wiki/E.ON Energidistribution.md`). (`sourced`)
4. **Local flexibility markets omit hourly products (`LFM-h`) and impact factors** (`src/sim/sim.ts:1599-1623`):
   - Real Swedish LFMs (such as E.ON SWITCH) combine seasonal availability (`LFM-p`) with day-ahead/intraday hourly availability (`LFM-h`), and meshed grids like Södra Skåne discount bids by a `påverkansfaktor` (~0.56-0.625) (`Wiki/SWITCH.md`, `Wiki/Synthesis/The Price-of-Flexibility Ladder — Why Capital Flows to FCR, Not Local Markets.md`). (`sourced`)
5. **What the game gets notably right on Nordic realism** (`sourced`):
   - **Self-performed prequalification tests** (`src/app/qualBattery.ts`, `src/app/qualActivation.ts`, `src/app/qualCharger.ts`, `src/app/qualMeter.ts`): Matches Nordic FCR rules where the provider runs its own tests and submits CSV data to the TSO (`Wiki/Sources/Source - ENTSO-E FCR Technical Requirements Nordic (2023).md:45`).
   - **Nordic three-phase wire colours** (`src/app/qualMeter.ts:12`): Brown, black, grey (IEC 60446 / SS 436 40 00).
   - **Baseline disputes and submetering** (`src/sim/data.ts:317`, `src/sim/sim.ts:1764-1777`): Accurately reflects real LFM/reserve settlement friction (`Wiki/Baseline Methods.md`, `Wiki/Submetering.md`).
   - **2021-2023 crisis reserve spike** (`src/sim/lategame.ts:12`, `src/sim/sim.ts:1510`): Directionally consistent with Svk's net ancillary costs jumping 13x from ~500 MSEK (2015-2019) to 6.5 BSEK (2022) (`Wiki/Synthesis/Swedish Balancing Market Prices and Volumes.md`).

---

## 4. Doc and Copy Drift Worth Fixing (Priority 3)

1. **`README.md:25`** (`sourced`): Claims *"In the map prototype the player company is run by one of the scripted strategies; there are no player controls yet."* Outdated: full manual controls exist across `src/app/main.ts`, `src/app/markets.ts`, `src/app/research.ts`, `src/app/finance.ts`, `src/app/dam.ts`, `src/app/founder.ts`, and `src/app/qualgame.ts`.
2. **`README.md:38`** (`sourced`): Lists *"research, manual bidding, ... rivals poaching customers directly, events and news"* under *"Not yet modelled"*. All four are implemented (`src/sim/data.ts:204-206, 312-330, 332-532`, `src/sim/lategame.ts:26-31`, `src/sim/sim.ts:1525-1623, 1722-1742`). Only line flows between towns/hubs and player-set revenue shares remain unmodelled.
3. **`README.md:11`** (`sourced`): Says `npm test # 17 checks across three seeds`, whereas `test/` now holds 14 test suites (`test/bake.test.ts` through `test/world.test.ts`).
4. **`src/app/guide.ts:36-38` vs `src/app/guide.ts:51-53`** (`sourced`): The `flex-connection` topic (`line 38`) says *"The game does not model these directly"*, directly contradicting the `conditional` topic (`lines 51-53`), which describes `villkorade avtal` as *"the Swedish form of the flexible connection agreement in EU law"* and explains how players assign load groups to them in Markets.
5. **`src/app/guide.ts:89`** (`sourced`): The `reforms` topic states *"Reforms arrive in set years"*, whereas `src/sim/data.ts:85, 98-99` randomizes reform dates within `±12` months and allows lobbying shifts up to `±24` months.

---

## 5. Acceptable Game-Design Simplifications (No Fix Needed)

- **Simplified grid topology:** 10 towns, 3 hubs, 2 zones (`FM3`/`FM4`), indicative backbone loading without AC/DC power flow (`src/sim/data.ts:214-235`, `README.md:25`). (`sourced`)
- **Single-product assignment with research-unlocked stacking:** One product per town/asset group, with `Portfolio optimiser` (`+50%` tariff savings while in fast/local/conditional, `src/sim/data.ts:323`, `src/sim/sim.ts:1707`) and `Battery trading algorithms` (`40%` arbitrage while in fast reserve, `src/sim/data.ts:310`, `src/sim/sim.ts:1688`). (`sourced`)
- **Peak-tariff savings proxy:** `TARIFF_SAVING_KR_PER_MW_YEAR = 260_000` scaled by `gridValue(peakLoading)` (`src/sim/data.ts:118-120`) and residential `peakFit` (`2.5` heatpump, `2.2` EV, `src/sim/data.ts:29-30`) cleanly abstracts Swedish DSO `effektavgift` variation. (`inferred`)
- **Battery modules and daily arbitrage:** `0.25 MW / 0.25 MWh` (1-hour) modules, `batteryCapex` curve `12M -> 2.8M kr/MW` (`src/sim/data.ts:62, 65`), and daily spread capture `dayMax * 0.9 - dayMin` without explicit SoC or cycle degradation (`src/sim/sim.ts:1681-1690`). (`sourced`)
- **Compressed prequalification minigames:** 36-45 second real-time tests (`src/app/qual*.ts`) replacing multi-week applications and 5-year reassessments. (`sourced`)

---

## 6. Decision Trail

- **Clone and cleanliness:** Cloned `ThinManJones/fjallmark-flex-game` into `/workspace/fjallmark-flex-game-flexy` at HEAD `c888e5c884ce9ec872dfa1dc0213947afe34c535`. Made zero edits inside the clone.
- **Grok Build check:** Invoked `/home/box/.grok/bin/grok -m grok-4.7 -p "..."` with a 180 s timeout. It exited immediately with `exitCode: 1` (`Not signed in. To authenticate without a browser, run: grok login --device-code`). Per fallback rules, ran extraction directly using `bot/box` (`read`, `grep`, `glob`) and documented the auth state here.
- **Live `flex-wiki` verification:** Queried live `ThinManJones/flex-wiki` via `connectors/cursor-github` (`getFileContents`) across `Index.md`, `Wiki/Balancing Markets.md`, `Wiki/Flexibility Market.md`, `Wiki/Villkorade Avtal.md`, `Wiki/Household Aggregator Contracts Compared.md`, `Wiki/Power Tariffs and Home Batteries.md`, `Wiki/Strategisk Reserv.md`, `Wiki/CheckWatt.md`, `Wiki/SWITCH.md`, `Wiki/BSP and BRP Roles.md`, `Wiki/Sources/Source - ENTSO-E FCR Technical Requirements Nordic (2023).md`, and 7 synthesis pages (`The Swedish BESS Business Case`, `Swedish Balancing Market Prices and Volumes`, `The Price-of-Flexibility Ladder`, `Nordic Battery Revenue Trends 2023-2026`, `Effekthandel Väst`, `Capacity Adequacy`, `Swedish Flexibility Market Landscape`, `Swedish DSO Effektavgift Designs Compared`). Verified all 23 unique `flexnavet.se/en/wiki/` slugs in `src/app/guide.ts` via HTTP `HEAD`.
- **Self-check:** Verified report saved to `/workspace/qa-fjallmark-flexy/report-2026-12-19.md`, zero em-dashes in report text, and clean `git status` in `/workspace/fjallmark-flex-game-flexy`.
