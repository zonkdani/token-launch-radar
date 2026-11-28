[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zonkdani/token-launch-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zonkdani/token-launch-radar/reward.svg)](https://make.fun/c/token-radar-01)

# Token Launch Radar

A radar that ranks pre-token DeFi protocols by implied launch value, with a sortable
dashboard, a per-protocol detail view (model breakdown, live-token comparables, farm plan),
and concrete farm plans for every row. Built for the make.fun bounty
[Build the best token launch radar](https://make.fun/c/token-radar-01).

## What it does

It reads a sealed DefiLlama snapshot (758 protocols, `as_of` 2026-11-14), covers all 40
watchlist protocols (TVL ≥ $50M, no token on record), and adds every rankable pre-token
protocol below the floor — 226 rows in total. Live-token protocols are kept apart as the
market's own comparables, never mixed into the ranking.

## The model (radar-2)

Implied value follows only from the snapshot's own figures. The model calibrates itself
from the snapshot at run time — no hand-picked list, no protocol name ever special-cased:

```
implied = round( tvl_usd x R(category) x G(7d growth) x A(age) x C(chains) )
```

- **R — category multiple.** The median market-cap-to-TVL of live-token protocols in the
  same category, shrunk toward the global median of 0.21× (k = 5). Categories with fewer
  than 3 live comparables use the global median outright, so one outlier cannot set the
  multiple for a whole category. Floored at 0.05×, capped at 2.0×.
- **G — bounded momentum.** `1 + 0.25 x tanh(change_7d / 50)`. A hot week cannot lift a
  value by more than 25%, and a cold week cannot cut it by more than 25%.
- **A — launch propensity.** `0.65 + 0.35 x P(age bucket) / P_max`, where P is the
  snapshot's own token-launch rate by age bucket (0–90d: 30%, 90–365d: 34%, 365–1095d:
  45%, >1095d: 79%). Older protocols are more likely to have launched, so the factor
  rises with age, 0.78 to 1.00.
- **C — chain reach.** `min(1.20, 1 + 0.05 x (n_chains - 1)) x (1.05 if Ethereum else 1)`,
  capped at 1.25×. More chains means a wider distribution surface.

The dashboard shows the full breakdown (TVL × R × G × A × C) for every protocol, the
launch probability it prices in, and the live-token comparables the category multiple is
calibrated on. The page recomputes each row from the same figures and checks the number
`board.json` carries.

## Farm plans

Every row gets a 7-step farm plan derived from its own record — category, chains, TVL and
age — never from a hand-written list of names. Steps are category-specific (lending,
perp DEX, spot DEX, bridge, staking, RWA, vaults, …), and the gas and cadence follow the
chains the protocol actually runs on (Ethereum is dear, the big L2s are cheap, Solana is
nearly free). Each step states its cost and time.

## Run it

Node 22+, standard library only. No network at run time.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

That writes `board.json` (the ranked board), `data.js` (the dashboard's dataset),
`dashboard/` (the static page), `screenshots/` (board, detail and filtered views) and
`dossier.json` (the summary the judge reads). The program runs twice in grading and both
runs must write identical bytes; this one does — it is deterministic on the sealed input.

## Layout

- `main.ts` — entrypoint: reads the snapshot, scores the board, writes the outputs,
  and checks the dossier and screenshot caps the scorer enforces.
- `lib/model.ts` — the radar-2 model: calibration, implied value, board, farm plans,
  and the dashboard dataset.
- `dashboard/` — the static page (`index.html`, `app.css`, `app.js`). No framework,
  no network; it reads `data.js` beside it.
- `screenshots/` — board, detail and filtered views, 1440×900.
- `vendor/makefun-board.ts` — the make.fun dossier library, vendored from the kit.

## License

MIT. See [LICENSE](LICENSE).
