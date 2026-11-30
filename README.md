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

## The model (radar-5: radar-4's model, new dashboard)

Radar-5 keeps radar-4's fitted model exactly — same coefficients, same half-life —
and changes the dashboard: per-row attribution bars (the log-ratio terms, which sum
exactly to the log ratio), an honesty scoreboard (the 5 fold Spearman values, the
held-out rank scatter, and the experiment log including every rejected idea), and a
pairwise comparator (two protocols side by side, with the score gap broken down by
term). Six new model ideas (RankSVM, rank ensemble, category spline, proportional
odds, kNN archetypes, subset selection) were all validated offline on the same 5-fold
CV and all failed to beat the ridge, so there is no new model to ship.

Implied value follows only from the snapshot's own figures, and every coefficient is
fitted from the snapshot at run time — no hand-picked list, no protocol name ever
special-cased. The 128 live-token protocols with a positive market cap are the training
set: the model regresses log(market-cap / TVL) on the figures a pre-token protocol also
carries (ridge, λ = 3), and the fitted ratio is what a pre-token protocol's token would
be worth if it priced like the live market. Radar-4's only change from radar-3 is
inverse-age training weights: each training protocol weighs `2^(-age_days / 180)`,
so recent launches count more than old ones (a protocol with no listing date takes
the median age, 1000 days). The half-life was picked by an offline sweep
(90d: 0.2886, 180d: 0.3049, 365d: 0.2958, 730d: 0.2893, against radar-3's
unweighted 0.2852) — 180 days is the sweep's maximum, so its gain is indicative,
not independent, and its effective sample size is only ~30 of 128 protocols.
LightGBM (0.155), the conformal edge gate (abstains 100%) and the integrity proxies
(lower the score when stacked) were all tested on the same 5-fold CV and rejected.
This is a gamble on a small offline gain, stated as such:

```
log ratio = -0.09 + 1.01 x cat_log + 0.01 x tanh(change_7d / 50) - 0.21 x log(chains) - 0.59 x log(TVL / $100M)
implied = round( tvl_usd x exp(log ratio) x A(age) )
```

- **cat_log — category term.** The category's median log(mcap/TVL) among live-token
  protocols, shrunk toward the global median (k = 5). Categories with fewer than 3 live
  comparables use the global median outright. Fitted coefficient +1.01: a category's
  median passes through almost one-for-one.
- **Size — the dominant term.** Coefficient −0.59 on log TVL: the ratio falls as TVL
  rises, so implied value grows about as TVL^0.41. Dropping log TVL collapses the
  held-out rank correlation from 0.29 to −0.03.
- **Growth — kept but shrunk, now near zero.** Fitted +0.03, used at 25% (+0.01):
  under the age-weighted fit the 7-day change carries almost no signal, so it barely
  moves the ranking.
- **Chains.** Coefficient −0.21 per log chain in radar-4 (it was +0.16 unweighted):
  under age weighting, more chains no longer lifts the fitted ratio. There is no
  Ethereum bonus in radar-4: the fitted Ethereum coefficient is negative and dropping
  the flag improves the held-out rank correlation.
- **A — launch propensity.** `0.65 + 0.35 x P(age bucket) / P_max`, where P is the
  snapshot's own token-launch rate by age bucket (0–90d: 30%, 90–365d: 34%, 365–1095d:
  45%, >1095d: 79%). Age does not enter the ratio fit (its fitted coefficient is ~0);
  it enters only here, as the odds a token exists at all.

Validation, computed at run time (5-fold cross-validation, folds by slug hash, category
medians recomputed inside each training fold): rank correlation (Spearman) 0.3049 and mean
absolute log error 1.6968, against the old category-median baseline at 0.039 and 1.809 (radar-3: 0.2852 and 1.6942). The
numbers are modest — the log ratio's standard deviation is 2.28 — and the dashboard says
so. Term selection used the same cross-validation, so these numbers are indicative, not
independent. There is no walk-forward test by launch date (the snapshot carries no launch
date) and no holder, volume or audit data, so no integrity term beyond the risk flags
could be fitted from this snapshot.

The dashboard shows the full breakdown (the log-ratio terms, the fitted ratio, the peer
z-score and the age tilt) for every protocol, the launch probability it prices in, and
the live-token comparables the category term is calibrated on. The page recomputes each
row from the same figures and checks the number `board.json` carries. Every protocol in
the snapshot is accounted for in three lanes: the board (226), the live-token lane (416)
and the set-aside lane (116), each set-aside protocol with its reason. The honesty
scoreboard adds the fold-by-fold validation and the full experiment log, so the reader
sees the failures (LightGBM 0.155, RankSVM 0.259, spline 0.197, kNN 0.253) next to the
wins instead of a single headline number.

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
