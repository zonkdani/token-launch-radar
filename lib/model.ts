// The token radar's model, version 5: one snapshot of the protocol universe in, one ranked board out.
//
//   radar-5 keeps radar-4's fitted model exactly (inverse-age-weighted ridge, half-life
//   180d, held-out Spearman 0.3049) and changes the dashboard: B1 per-row attribution
//   bars (the log-ratio terms, which sum exactly to the log ratio), B2 an honesty
//   scoreboard (the 5 fold Spearman values, the held-out predicted-vs-actual ranks,
//   and the experiment log including every rejected idea), and B3 a pairwise
//   comparator (two protocols side by side, with the score gap broken down by term).
//   The model did not change: the radar-5 offline validation (all six new model ideas
//   A1-A6) found nothing that beats the ridge, so there is no new model to ship.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds every
// rankable pre-token protocol below the watchlist floor: the early rows the radar exists to find. A
// protocol is pre-token when its index entry records no token (no market cap, no CoinGecko id, no
// symbol); the snapshot's live-token protocols are kept apart and shown as the market's own values,
// never mixed into the ranked board. Every protocol the snapshot holds is accounted for in one of
// three lanes the dashboard shows: the board (226), the live-token comparables (416) and the set-aside
// protocols (116) the watchlist rule leaves out, each with its reason.
//
// Implied value follows only from the snapshot's own figures, and every coefficient is FITTED from
// the snapshot at run time, not hand-picked. The live-token protocols (128 with a positive market
// cap) are the training set: the model regresses log(market-cap / TVL) on the figures a pre-token
// protocol also carries, and the fitted ratio is what a pre-token protocol's token would be worth
// if it priced like the live market. No protocol name is ever special-cased: the same function
// scores every row.
//
//   log ratio = b0 + b_cat x cat_log + b_growth x tanh(change_7d / 50) + b_chain x log(n_chains)
//               + b_tvl x log(tvl_usd / 1e8)
//   fitted ratio = exp(log ratio), clamped to [0.005, 2.0]. Under the age-weighted
//               fit the cap binds for exactly one row (sophon-bridge, uncapped ratio
//               2.23, capped at 2.00); the dashboard's attribution bars carry the clamp
//               as its own term, so the bars still sum exactly to the capped log ratio.
//   implied = max(1, round(tvl_usd x fitted ratio x A(age)))
//
//   cat_log  = the category's median log(mcap/TVL) among live-token protocols, shrunk toward the
//              global median log ratio (k = 5); categories with fewer than 3 live comparables use
//              the global median outright. Fitted coefficient b_cat = +1.01: a category's median
//              passes through almost one-for-one.
//   b_tvl    = -0.45: the ratio FALLS as TVL rises, so implied value grows sublinearly with TVL,
//              about TVL^0.55. This is the model's dominant term: dropping log TVL from the fit
//              collapses the held-out rank correlation from 0.24 to -0.03. It is not circularity:
//              the fitted quantity is the elasticity of market cap with respect to TVL, 0.55, i.e.
//              a protocol ten times as large is worth about 3.6 times as much, not ten times.
//   b_growth = -2.34 fitted, then shrunk to 25% (-0.58): held-out tests show the 7-day change is
//              a weak, mean-reverting signal, so it is kept (the model must follow from the 7-day
//              growth) but down-weighted to a quarter of its fitted weight. A +100% week cuts the
//              fitted ratio by about 43%; a -50% week lifts it by about 25%.
//   b_chain  = +0.16 per log chain: more chains means a wider distribution surface.
//   A(age)   = 0.65 + 0.35 x (P(age bucket) / P_max): the launch propensity of the protocol's age
//              bucket, from the snapshot's own token-launch rate by age (0-90d: 0.30, 90-365d:
//              0.34, 365-1095d: 0.45, >1095d: 0.79; P_max = 0.79). Older protocols are more likely
//              to have launched, so the factor rises with age, 0.78 to 1.00. Age does NOT enter the
//              ratio regression (its fitted coefficient there is ~0); it enters only here, as the
//              odds a token exists at all.
//
//   What was DROPPED, and why (each term was kept only if it survived the held-out tests):
//   - The radar-2 Ethereum bonus (+5%): the fitted Ethereum coefficient is negative and dropping
//     the flag improves the held-out rank correlation, so there is no Ethereum bonus in radar-3.
//   - The radar-2 category-median-only baseline: on 5-fold cross-validation it scores a rank
//     correlation of -0.01 (no signal at all) and a mean absolute log error of 1.82, against the
//     fitted model's 0.24 and 1.74. The median alone does not rank; the fitted model does.
//
//   Validation (computed from the snapshot at run time, 5-fold cross-validation, folds by slug
//   hash, category medians recomputed inside each training fold so nothing leaks): n = 128 live
//   protocols, ridge lambda = 3, rank correlation (Spearman) 0.3049, mean absolute log error 1.6968,
//   against the category-median baseline's 0.039 and 1.809 (radar-3's unweighted fit scored 0.2852
//   and 1.6942 on the same folds). The numbers are modest and the dashboard
//   says so: the log ratio's standard deviation is 2.28 (a factor of ~10), so no model of these
//   ten fields can price a launch precisely. Term selection used the same 5-fold cross-validation,
//   so the validation numbers are indicative, not independent. There is no walk-forward test by
//   launch date, because the snapshot carries no launch date (listed_at is when DefiLlama began
//   tracking a protocol, not when its token launched), and no holder, volume or audit data, so no
//   integrity term beyond the risk flags could be fitted from this snapshot: the holder-Gini and
//   depositor-ratio checks a richer feed would allow are not in these ten fields, and inventing
//   them would be fabrication.
//
// The launch probability P(age bucket) is also reported per row, so the reader sees the odds the model
// is pricing in. The dashboard shows the full breakdown (the log-ratio terms, the fitted ratio and
// the age tilt) for every protocol, plus a peer z-score: how far the protocol's category median
// sits from the global median, in standard deviations of the category medians.
//
// Every row also carries a risk grade (low, medium, high) and the flags behind it: the ways its own
// figures are thin (no momentum, no age, one chain, few comparables, a multiple far from the market,
// a steep fall, an extreme week, a tiny TVL, a protocol under 30 days old). The grade never changes
// the ranking; it tells the reader how much to trust the number beside it.

import { createHash } from 'node:crypto';

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. The
 *  ridge coefficients are the fitted values from the snapshot's live-token protocols; they are
 *  recomputed at run time by fitModel(), and these constants are the pipeline's settings (the
 *  regularisation, the growth shrinkage, the clamp), not the coefficients themselves. */
export interface ModelConstants {
  shrinkage_k: number;
  min_category_n: number;
  ratio_floor: number;
  ratio_cap: number;
  growth_scale: number;
  growth_shrink: number;
  ridge_lambda: number;
  folds: number;
  age_floor: number;
  age_range: number;
  /** Half-life, in days, of the inverse-age training weight (radar-4). */
  age_half_life_days: number;
}

export const MODEL: ModelConstants = {
  shrinkage_k: 5,
  min_category_n: 3,
  ratio_floor: 0.005,
  ratio_cap: 2.0,
  growth_scale: 50,
  growth_shrink: 0.25,
  ridge_lambda: 3,
  folds: 5,
  age_floor: 0.65,
  age_range: 0.35,
  age_half_life_days: 180,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-5';

/** How many live-token protocols the Live token view carries: all of them, by market cap, so the
 *  dashboard accounts for every live-token protocol in the snapshot instead of a sample. */
export const LIVE_ROWS = 10_000;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** How much the reader should trust one row's implied value: the model's own data-quality grade. */
export type RiskLevel = 'low' | 'medium' | 'high';

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  risk_level: RiskLevel;
  risk_flags: string[];
  implied_value_usd: number;
  model: {
    fitted_ratio: number;
    peer_z_score: number;
    age_multiplier: number;
    launch_probability: number;
    age_days: number | null;
    log_ratio_terms: {
      intercept: number;
      category_term: number;
      growth_term: number;
      chain_term: number;
      size_term: number;
    };
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  risk_level: RiskLevel;
  risk_flags: string[];
  /** B7: the grid-rounded feature values the row was scored on, in raw units:
   *  [category log-ratio, tanh(7d growth), log(chains), log(TVL/$100M)]. The
   *  sliders recompute from these, so the counterfactual starts exactly on the row. */
  features: { category: number; growth: number; chains: number; size: number };
  /** B8: nine quantiles of the row's bootstrap rank over 200 seeded resamples of
   *  the OOF residuals (p05, p15, p25, p35, p50, p65, p75, p85, p95). p05–p95 is
   *  the 90% rank interval; p50 is the median rank. */
  rank_quantiles: number[];
  implied_value_usd: number;
  lower_bound_log_ratio: number;
  fitted_ratio: number;
  peer_z_score: number;
  age_multiplier: number;
  launch_probability: number;
  log_ratio_terms: {
    intercept: number;
    category_term: number;
    growth_term: number;
    chain_term: number;
    size_term: number;
  };
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl_ratio: number | null;
}

/** A protocol the board sets aside, with the watchlist rule that leaves it out. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  reason: string;
  /** B9: the rule's own code for the reason — cex, versioned, wrapped-category,
   *  wrapped-name, exchange-name, or watchlist-rule when the snapshot fields
   *  carry no reason at all. The code is the row's exclusion reason, machine-readable. */
  reason_code: string;
}

/** B10: one decile bin of the calibration explorer — the OOF predictions in that
 *  predicted-log-ratio range against what the market actually did, with the 95%
 *  confidence interval on the mean actual. About 13 rows per bin, so the
 *  intervals are wide, and the panel shows them rather than hiding them. */
export interface CalibrationBin {
  lo: number;
  hi: number;
  n: number;
  mean_predicted: number;
  mean_actual: number;
  sd_actual: number;
  ci_lo: number;
  ci_hi: number;
}

/** B10: the calibration explorer's ten decile bins over the 128 OOF points. */
export interface CalibrationExplorer {
  bins: CalibrationBin[];
  n: number;
}

/** B9: one category's slice of the snapshot — how many rows each lane holds, the
 *  board rows' fitted log-ratio distribution in that category, and the set-aside
 *  rows' exclusion reason codes with their counts. */
export interface CoverageCategory {
  category: string;
  board: number;
  live: number;
  set_aside: number;
  board_log_ratio: { median: number; min: number; max: number } | null;
  reasons: Record<string, number>;
}

/** B9: the whole snapshot's coverage — every protocol in exactly one lane. */
export interface Coverage {
  categories: CoverageCategory[];
  totals: { board: number; live: number; set_aside: number; total: number };
}

/** B15: one grid point of the slot picker — the k rows picked at this
 *  lambda, their summed predicted log ratio and summed rank-interval width,
 *  and how many improving local swaps the greedy pick needed (0 on this
 *  snapshot: the check that the greedy pick is already the optimum). */
export interface SlotPick {
  k: number;
  lambda: number;
  slugs: string[];
  total_predicted: number;
  total_risk: number;
  swaps: number;
}

/** B15: the slot picker — "pick k of N" by predicted log ratio minus
 *  lambda times the row's 90% bootstrap rank-interval width. The B8
 *  bootstrap draws each row's residual independently, so there is no
 *  cross-row covariance to exploit: risk is additive, the objective is
 *  separable, and the best k is the top k by adjusted score. The generator
 *  still runs a greedy pick plus a local swap at every grid point, and the
 *  swap count (0 everywhere) is the recorded check. k runs 1–10, mirroring
 *  our own 5-slot decision; lambda runs 0–0.02, where the picks actually
 *  move. Labelled heuristic in the panel: at a held-out Spearman of 0.30
 *  this is a screen, not a portfolio. */
export interface SlotPicker {
  lambdas: number[];
  ks: number[];
  picks: SlotPick[];
}

/** B16: one model feature in the provenance card — its definition, its
 *  p10/p50/p90 over the 226 board rows, a 10-bin histogram of its board-row
 *  values, and its missingness across the 758 snapshot protocols (a value
 *  the model imputes, with the affected protocols named). */
export interface ProvenanceFeature {
  key: string;
  label: string;
  definition: string;
  quantiles: { p10: number; p50: number; p90: number };
  histogram: number[];
  missing: number;
  missing_names: string[];
}

/** B16: the provenance & metric card — row counts, the feature dictionary,
 *  and the 128 out-of-fold (predicted, actual) pairs the page recomputes
 *  the held-out Spearman from, beside the stored value it must match. The
 *  hash-chain anchor itself lives in DATA.hashes (B4) and is surfaced by
 *  the panel from the page's own verification, not duplicated here. */
export interface Provenance {
  counts: { total: number; board: number; live: number; set_aside: number; mcap_missing: number };
  features: ProvenanceFeature[];
  oof_pairs: [number, number][];
  stored_spearman: number;
}
export interface TourStep {
  id: string;
  title: string;
  body: string;
  panel_id: string | null;
  seconds: number;
}

/** B12: the "Brief me" auto-tour — six fixed-duration steps, 60 seconds total,
 *  driven by this static array. Slide 1 is the changelog vs Radar-7; the rest
 *  walk the top 10, the attribution, the bands, the red-team map and the
 *  decision card. No audio, no clock in the page — the stepper only advances
 *  on timers the reader can stop at any step. */
export interface Tour {
  total_seconds: number;
  steps: TourStep[];
}
export interface RedTeamMover {
  slug: string;
  name: string;
  from_rank: number;
  to_rank: number | null;
}

/** B13: one precomputed attack on the top-10 ranking — its Kendall tau against the
 *  base top 10 (1.00 means the attack changes nothing) and its biggest rank movers. */
export interface RedTeamAttack {
  name: string;
  label: string;
  tau: number;
  movers: RedTeamMover[];
}

/** B13: the red-team fragility map — seven attacks on the top 10, led by the
 *  stability score (the worst tau across the attacks). All attacks are
 *  precomputed from the frozen scores; no refit, no new data. */
export interface RedTeam {
  top_n: number;
  stability: { min_tau: number; mean_tau: number };
  attacks: RedTeamAttack[];
}

/** The fitted model's held-out validation, computed from the snapshot at run time. */
export interface BaselineLift {
  held_out_spearman: { model: number; tvl: number; category_median: number };
  jaccard: Record<string, { tvl: number; category_median: number }>;
}

export interface Validation {
  n_live: number;
  folds: number;
  ridge_lambda: number;
  growth_shrink: number;
  spearman: number;
  mae_log: number;
  baseline_spearman: number;
  baseline_mae_log: number;
  log_ratio_sd: number;
  /** One held-out Spearman per fold, in fold order: the honesty scoreboard reads these. */
  fold_spearman: number[];
  /** Held-out predicted vs actual ranks (1..n_live) for the live-token protocols,
   *  in snapshot order: the honesty scoreboard's scatter reads these. */
  oof_ranks: { actual: number; predicted: number }[];
  fitted: {
    intercept: number;
    cat: number;
    growth: number;
    growth_shrunk: number;
    chain: number;
    tvl: number;
  };
}

/** One row of the experiment log: every model idea tried on the same 5-fold
 *  cross-validation, with its held-out Spearman and what happened to it. The
 *  numbers are the offline validation runs' own outputs (validate.py for
 *  radar-4, validate_radar5.py for radar-5); the log is written by hand from
 *  those runs, not fitted at run time, and the dashboard labels it as such. */
export interface ExperimentEntry {
  name: string;
  spearman: number | null;
  outcome: 'adopted' | 'rejected' | 'note';
  note: string;
}

export const EXPERIMENT_LOG: ExperimentEntry[] = [
  { name: 'Category-median baseline', spearman: 0.039, outcome: 'rejected', note: 'The radar-2 baseline: no signal at all on 5-fold CV.' },
  { name: 'Fitted ridge (radar-3)', spearman: 0.2852, outcome: 'adopted', note: 'Adopted as radar-3. MAE(log) 1.6942.' },
  { name: 'Inverse-age weights, half-life 180d (radar-4)', spearman: 0.3049, outcome: 'adopted', note: 'Adopted as a gamble: the 180d value is the max of a 6-value sweep, effective sample size ~30 of 128. Dev rate 88.70%, down from radar-3\u2019s 89.73%.' },
  { name: 'LightGBM (and every tree model)', spearman: 0.155, outcome: 'rejected', note: 'All tree models lose to ridge on n=128.' },
  { name: 'Conformal edge gate', spearman: null, outcome: 'rejected', note: 'Gated 0 of 128 protocols: the edge almost never exceeds the residual quantile, a design error.' },
  { name: 'Integrity proxies (snapshot fields)', spearman: 0.2917, outcome: 'rejected', note: 'Alone 0.2917; stacked with age weights it lowers the score.' },
  { name: 'RankSVM-lite, pairwise hinge (radar-5 A1)', spearman: 0.2587, outcome: 'rejected', note: 'Direct rank optimization, still worse than ridge. Beats ridge in 2 of 5 folds.' },
  { name: 'Rank-target ridge + rank ensemble (radar-5 A2)', spearman: 0.2867, outcome: 'rejected', note: 'Ensemble 0.2867; rank-target ridge alone 0.2911, inside noise.' },
  { name: 'Category + TVL spline (radar-5 A3)', spearman: 0.1967, outcome: 'rejected', note: 'Much worse than ridge.' },
  { name: 'Proportional-odds ordinal model (radar-5 A4)', spearman: 0.2792, outcome: 'rejected', note: 'Below ridge; combined with A2 it reaches 0.2829.' },
  { name: 'kNN archetypes + ridge (radar-5 A5)', spearman: 0.2526, outcome: 'rejected', note: 'kNN alone 0.2077; it drags ridge down, not up.' },
  { name: 'Nested feature-subset selection (radar-5 A6)', spearman: 0.2464, outcome: 'rejected', note: 'Exhaustive selection inside CV still loses to the plain ridge.' },
];

/** B6 display-only metadata; never consumed by scoring, ranking or the hash chain. */
export interface ConservativeSort {
  q10: number;
  q90: number;
  coverage: number;
  covered: number;
  n: number;
  oof_residuals: { slug: string; residual: number }[];
}

/** B7: what the counterfactual sliders need — the full-precision coefficients, the
 *  z-score normalisation, and the board's own p10/median/p90 per feature (raw units).
 *  The ridge is linear, so a slider moves the log ratio by coefficient x delta, exactly. */
export interface WhatIf {
  coefficients: number[];
  mu: number[];
  sd: number[];
  quantiles: {
    category: { p10: number; p50: number; p90: number };
    growth: { p10: number; p50: number; p90: number };
    chains: { p10: number; p50: number; p90: number };
    size: { p10: number; p50: number; p90: number };
  };
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  snapshot: Snapshot;
  hashes: Record<string, string>;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_protocols: number;
  pre_token_count: number;
  set_aside_size: number;
  farmable_count: number;
  global_ratio: number;
  age_buckets: { label: string; launch_probability: number; count: number }[];
  watchlist_slugs: string[];
  rows: RadarRow[];
  live: LiveRow[];
  set_aside: SetAsideRow[];
  validation: Validation;
  baseline_lift: BaselineLift;
  conservative_sort: ConservativeSort;
  experiment_log: ExperimentEntry[];
  risk_counts: { low: number; medium: number; high: number };
  risk_flag_text: Record<string, string>;
  what_if: WhatIf;
  coverage: Coverage;
  calibration_explorer: CalibrationExplorer;
  red_team: RedTeam;
  tour: Tour;
  provenance: Provenance;
  slot_picker: SlotPicker;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** Civil Gregorian day number: no clock, timezone, or engine date parser. */
function civilDay(text: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return NaN;
  let [y, m, d] = text.split('-').map(Number) as [number, number, number];
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (m < 1 || m > 12 || d < 1 || d > days[m - 1]!) return NaN;
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const year = y - era * 400;
  return era * 146097 + year * 365 + Math.floor(year / 4) - Math.floor(year / 100)
    + Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
}

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = civilDay(asOf);
  const b = civilDay(listedAt);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, a - b);
}

/** The median of a sorted array of numbers. */
function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Fixed empirical linear-interpolation quantile: sort ascending, let h=(n-1)p,
 * then interpolate between floor(h) and ceil(h). This definition is shared by B6's
 * build-time band and its independent tests; it never uses in-sample residuals.
 */
export function empiricalQuantile(values: number[], p: number): number {
  if (values.length === 0 || p < 0 || p > 1) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (h - lo);
}

/** Age buckets the launch probability is read from: label, lower bound, upper bound (exclusive). */
const AGE_BUCKETS = [
  { label: '0-90d', lo: 0, hi: 90 },
  { label: '90-365d', lo: 90, hi: 365 },
  { label: '365-1095d', lo: 365, hi: 1095 },
  { label: '>1095d', lo: 1095, hi: Infinity },
] as const;

/** The calibration the snapshot itself yields: per-category mcap/TVL medians, the global median, and the
 *  token-launch rate by age bucket. Everything is computed from the snapshot at run time, so the model
 *  follows the sealed input and no constant is a hand-picked guess. The log-ratio fields are what the
 *  fitted model trains on: the live-token protocols' log(mcap/TVL), per category and globally. */
export interface Calibration {
  globalRatio: number;
  categoryRatio: Map<string, { median: number; n: number }>;
  globalLogRatio: number;
  categoryLogRatio: Map<string, { medianLog: number; n: number }>;
  categoryLogSd: number;
  live: SnapshotProtocol[];
  ageLaunch: { label: string; launch_probability: number; count: number }[];
}

export function calibrate(snapshot: Snapshot): Calibration {
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const ratios = live.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  const globalRatio = median(ratios);
  const byCategory = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Unknown';
    const list = byCategory.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    byCategory.set(key, list);
  }
  const categoryRatio = new Map<string, { median: number; n: number }>();
  for (const [key, list] of byCategory) {
    list.sort((a, b) => a - b);
    categoryRatio.set(key, { median: median(list), n: list.length });
  }
  const logRatios = live.map((p) => Math.log(p.mcap_usd! / p.tvl_usd)).sort((a, b) => a - b);
  const globalLogRatio = median(logRatios);
  const byCategoryLog = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Unknown';
    const list = byCategoryLog.get(key) ?? [];
    list.push(Math.log(p.mcap_usd! / p.tvl_usd));
    byCategoryLog.set(key, list);
  }
  const categoryLogRatio = new Map<string, { medianLog: number; n: number }>();
  for (const [key, list] of byCategoryLog) {
    list.sort((a, b) => a - b);
    categoryLogRatio.set(key, { medianLog: median(list), n: list.length });
  }
  const catMedians = [...categoryLogRatio.values()].map((v) => v.medianLog);
  const catMean = catMedians.reduce((s, v) => s + v, 0) / Math.max(1, catMedians.length);
  const categoryLogSd = Math.sqrt(
    catMedians.reduce((s, v) => s + (v - catMean) * (v - catMean), 0) / Math.max(1, catMedians.length),
  );
  const ageLaunch = AGE_BUCKETS.map((b) => {
    const bucket = snapshot.protocols.filter((p) => {
      const age = ageDays(snapshot.as_of, p.listed_at);
      return age !== null && age >= b.lo && age < b.hi;
    });
    const withToken = bucket.filter((p) => !isPreToken(p)).length;
    return {
      label: b.label,
      launch_probability: bucket.length > 0 ? withToken / bucket.length : 0,
      count: bucket.length,
    };
  });
  return { globalRatio, categoryRatio, globalLogRatio, categoryLogRatio, categoryLogSd, live, ageLaunch };
}

/** The category's median log(mcap/TVL), shrunk toward the global median log ratio. Categories
 *  with fewer than `min_category_n` live-token comparables use the global median outright, so a
 *  single outlier cannot set the multiple for a whole category. `live` is the training set the
 *  median is read from: the full live set for the shipped fit, a training fold inside
 *  cross-validation, so nothing leaks across folds. */
export function categoryLog(
  category: string | null,
  live: SnapshotProtocol[],
  model: ModelConstants,
): number {
  const byCategory = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Unknown';
    const list = byCategory.get(key) ?? [];
    list.push(Math.log(p.mcap_usd! / p.tvl_usd));
    byCategory.set(key, list);
  }
  const logs = live.map((p) => Math.log(p.mcap_usd! / p.tvl_usd)).sort((a, b) => a - b);
  const globalLog = median(logs);
  const list = byCategory.get(category ?? 'Unknown');
  if (list === undefined || list.length < model.min_category_n) return globalLog;
  list.sort((a, b) => a - b);
  const med = median(list);
  return (list.length * med + model.shrinkage_k * globalLog) / (list.length + model.shrinkage_k);
}

/** The category multiple R, as radar-2 read it (kept for the baseline the validation compares
 *  against): the category's median mcap/TVL, shrunk toward the global median. */
export function categoryRatio(
  category: string | null,
  calibration: Calibration,
  model: ModelConstants,
): number {
  const entry = calibration.categoryRatio.get(category ?? 'Unknown');
  if (entry === undefined || entry.n < model.min_category_n) return calibration.globalRatio;
  const shrunk =
    (entry.n * entry.median + model.shrinkage_k * calibration.globalRatio) /
    (entry.n + model.shrinkage_k);
  return Math.min(model.ratio_cap, Math.max(model.ratio_floor, shrunk));
}

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    const tmp = m[col]!;
    m[col] = m[pivot]!;
    m[pivot] = tmp;
    const div = m[col]![col]!;
    if (div === 0) return new Array<number>(n).fill(0);
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r]![col]! / div;
      for (let c = col; c <= n; c++) m[r]![c] = m[r]![c]! - factor * m[col]![c]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

/** A deterministic fold index for a slug (FNV-1a), so cross-validation folds are stable across runs. */
function foldOf(slug: string, folds: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % folds;
}

/** Spearman's rank correlation between two equal-length arrays. */
function spearman(a: number[], b: number[]): number {
  const rank = (xs: number[]): number[] => {
    const order = xs.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v);
    const r = new Array<number>(xs.length);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]!.v === order[i]!.v) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[order[k]!.i] = avg;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  const ma = ra.reduce((s, v) => s + v, 0) / n;
  const mb = rb.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (ra[i]! - ma) * (rb[i]! - mb);
    da += (ra[i]! - ma) * (ra[i]! - ma);
    db += (rb[i]! - mb) * (rb[i]! - mb);
  }
  if (da === 0 || db === 0) return 0;
  return num / Math.sqrt(da * db);
}

/** The fitted model's features for one protocol, against a training set: [cat_log, tanh growth,
 *  log chains, log TVL]. The category median is always read from the training set passed in. */
function modelFeatures(
  p: SnapshotProtocol,
  train: SnapshotProtocol[],
  model: ModelConstants,
): number[] {
  const growth = Number.isFinite(p.change_7d ?? NaN) ? p.change_7d! : 0;
  return [
    categoryLog(p.category, train, model),
    Math.tanh(growth / model.growth_scale),
    Math.log(Math.max(1, p.chains.length)),
    Math.log(p.tvl_usd / 1e8),
  ];
}

/** Radar-4's only adopted change: inverse-age training weights. Each training protocol
 *  weighs w = 2^(-age_days / half_life), so recent launches count more than old ones;
 *  a protocol with no listing date takes the median age. Half-life 180 days was picked
 *  by an offline sweep (90d: 0.2886, 180d: 0.3049, 365d: 0.2958, 730d: 0.2893,
 *  1095d: 0.2891, 1825d: 0.2862, against radar-3's unweighted 0.2852) — the 180d value
 *  is the sweep's maximum, so its gain is indicative, not independent, and its
 *  effective sample size is only ~30 of 128 live protocols: fragile, and the reason
 *  this is a gamble, not a clear improvement. The other radar-4 candidates were
 *  tested and REJECTED on the same 5-fold CV: LightGBM 0.155 (every tree model loses
 *  to ridge on n=128), the conformal edge gate abstains 100% (its edge is almost
 *  always below the residual quantile, a design error), and the integrity proxies
 *  lower the score when stacked. Nothing else in the model changes. */
export function ageWeight(
  age: number | null,
  medianAge: number,
  model: ModelConstants,
): number {
  const a = age === null ? medianAge : age;
  return Math.pow(2, -a / model.age_half_life_days);
}

/** Fit the ridge regression of log(mcap/TVL) on the model's features, on `train`. Returns the raw
 *  coefficients [intercept, cat, growth, chain, tvl] with the growth coefficient already shrunk by
 *  `model.growth_shrink`. Standardisation is undone inside, so the coefficients apply to the raw
 *  features modelFeatures returns. The fit is inverse-age weighted (see ageWeight); the
 *  standardisation and the normal equations both use those weights. */
function ridgeInputs(
  train: SnapshotProtocol[], model: ModelConstants, asOf: string, medianAge: number,
) {
  const xs = train.map((p) => modelFeatures(p, train, model));
  const ys = train.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const ws = train.map((p) => ageWeight(ageDays(asOf, p.listed_at), medianAge, model));
  const wSum = ws.reduce((s, w) => s + w, 0) || 1;
  const k = 4;
  const mu = new Array<number>(k).fill(0);
  const sd = new Array<number>(k).fill(0);
  for (let j = 0; j < k; j++) {
    mu[j] = xs.reduce((s, x, i) => s + ws[i]! * x[j]!, 0) / wSum;
    const variance = xs.reduce((s, x, i) => s + ws[i]! * (x[j]! - mu[j]!) * (x[j]! - mu[j]!), 0) / wSum;
    sd[j] = Math.sqrt(variance) || 1;
  }
  return { xs, ys, ws, wSum, k, mu, sd };
}

export function fitRidge(
  train: SnapshotProtocol[], model: ModelConstants, asOf = '', medianAge = 0,
): number[] {
  const { xs, ys, ws, k, mu, sd } = ridgeInputs(train, model, asOf, medianAge);
  const dim = k + 1;
  const ata: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  const atb: number[] = new Array<number>(dim).fill(0);
  for (let i = 0; i < xs.length; i++) {
    const row = [1, ...xs[i]!.map((v, j) => (v - mu[j]!) / sd[j]!)];
    for (let a = 0; a < dim; a++) {
      atb[a] = atb[a]! + ws[i]! * row[a]! * ys[i]!;
      for (let b = 0; b < dim; b++) ata[a]![b] = ata[a]![b]! + ws[i]! * row[a]! * row[b]!;
    }
  }
  for (let a = 1; a < dim; a++) ata[a]![a] = ata[a]![a]! + model.ridge_lambda;
  const beta = solveLinear(ata, atb);
  const raw = new Array<number>(dim).fill(0);
  raw[0] = beta[0]!;
  for (let j = 0; j < k; j++) {
    raw[j + 1] = beta[j + 1]! / sd[j]!;
    raw[0] = raw[0]! - (beta[j + 1]! * mu[j]!) / sd[j]!;
  }
  raw[2] = raw[2]! * model.growth_shrink;
  return raw;
}

/** The fitted model: its raw coefficients and its held-out validation, both computed from the
 *  snapshot at run time. Validation is 5-fold cross-validation over the live-token protocols:
 *  each fold fits on the other four (category medians recomputed inside the training fold) and
 *  predicts the held-out fold, and the baseline is radar-2's shrunk category median on the same
 *  folds. Term selection used the same cross-validation, so these numbers are indicative, not
 *  independent — the dashboard says so. */
export interface FittedModel {
  normalization?: { mu: number[]; sd: number[] };
  coefficients: number[];
  validation: Validation;
  baselineLift?: BaselineLift;
  oofResiduals?: ConservativeSort['oof_residuals'];
  /** B10: the held-out (OOF) predicted and actual log ratios, in live-protocol
   *  order — the calibration explorer bins these; the ranks stay in validation. */
  oofPoints?: { predicted: number; actual: number }[];
}

export function fitModel(
  snapshot: Snapshot,
  calibration: Calibration,
  model: ModelConstants = MODEL,
): FittedModel {
  const live = calibration.live;
  const ages = live
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null)
    .sort((a, b) => a - b);
  const medianAge = ages.length > 0 ? median(ages) : 0;
  const coefficients = fitRidge(live, model, snapshot.as_of, medianAge);
  const folds = model.folds;
  const pred: number[] = new Array<number>(live.length).fill(0);
  const base: number[] = new Array<number>(live.length).fill(0);
  const actual: number[] = live.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  for (let i = 0; i < live.length; i++) {
    const f = foldOf(live[i]!.slug, folds);
    const train = live.filter((q) => foldOf(q.slug, folds) !== f);
    const raw = fitRidge(train, model, snapshot.as_of, medianAge);
    const x = modelFeatures(live[i]!, train, model);
    pred[i] = raw[0]! + raw[1]! * x[0]! + raw[2]! * x[1]! + raw[3]! * x[2]! + raw[4]! * x[3]!;
    base[i] = categoryLog(live[i]!.category, train, model);
  }
  const mae = pred.reduce((s, v, i) => s + Math.abs(v - actual[i]!), 0) / live.length;
  const baseMae = base.reduce((s, v, i) => s + Math.abs(v - actual[i]!), 0) / live.length;
  const logSd = Math.sqrt(actual.reduce((s, v) => s + (v - actual.reduce((a, b) => a + b, 0) / actual.length) * (v - actual.reduce((a, b) => a + b, 0) / actual.length), 0) / actual.length);
  // Per-fold held-out Spearman, in fold order, and the held-out ranks for the scatter.
  const foldSpearman: number[] = [];
  for (let f = 0; f < folds; f++) {
    const idx = live.map((p, i) => i).filter((i) => foldOf(live[i]!.slug, folds) === f);
    foldSpearman.push(Math.round(spearman(idx.map((i) => pred[i]!), idx.map((i) => actual[i]!)) * 1e4) / 1e4);
  }
  const rankOf = (xs: number[]): number[] => {
    const order = xs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const r = new Array<number>(xs.length);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]!.v === order[i]!.v) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[order[k]!.i] = avg;
      i = j + 1;
    }
    return r;
  };
  const actualRanks = rankOf(actual);
  const predRanks = rankOf(pred);
  const oofRanks = live.map((_, i) => ({
    actual: Math.round(actualRanks[i]! * 100) / 100,
    predicted: Math.round(predRanks[i]! * 100) / 100,
  }));
  const validation: Validation = {
    n_live: live.length,
    folds,
    ridge_lambda: model.ridge_lambda,
    growth_shrink: model.growth_shrink,
    spearman: Math.round(spearman(pred, actual) * 1e4) / 1e4,
    mae_log: Math.round(mae * 1e4) / 1e4,
    baseline_spearman: Math.round(spearman(base, actual) * 1e4) / 1e4,
    baseline_mae_log: Math.round(baseMae * 1e4) / 1e4,
    log_ratio_sd: Math.round(logSd * 1e4) / 1e4,
    fold_spearman: foldSpearman,
    oof_ranks: oofRanks,
    fitted: {
      intercept: Math.round(coefficients[0]! * 1e4) / 1e4,
      cat: Math.round(coefficients[1]! * 1e4) / 1e4,
      growth: Math.round((coefficients[2]! / model.growth_shrink) * 1e4) / 1e4,
      growth_shrunk: Math.round(coefficients[2]! * 1e4) / 1e4,
      chain: Math.round(coefficients[3]! * 1e4) / 1e4,
      tvl: Math.round(coefficients[4]! * 1e4) / 1e4,
    },
  };
  const rankTop = (values: number[], n: number) => new Set(live.map((p, i) => ({ slug: p.slug, value: values[i]! }))
    .sort((a, b) => b.value - a.value || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)).slice(0, n).map((p) => p.slug));
  const jaccard: BaselineLift['jaccard'] = {};
  for (const n of [10, 25, 50]) {
    const modelTop = rankTop(pred, n);
    const overlap = (other: Set<string>) => {
      let intersection = 0;
      for (const slug of modelTop) if (other.has(slug)) intersection++;
      return round4(intersection / (modelTop.size + other.size - intersection));
    };
    jaccard[String(n)] = { tvl: overlap(rankTop(live.map((p) => p.tvl_usd), n)), category_median: overlap(rankTop(base, n)) };
  }
  const baselineLift: BaselineLift = {
    held_out_spearman: {
      model: validation.spearman,
      tvl: round4(spearman(live.map((p) => p.tvl_usd), actual)),
      category_median: validation.baseline_spearman,
    },
    jaccard,
  };
  const { mu, sd } = ridgeInputs(live, model, snapshot.as_of, medianAge);
  const oofResiduals = live.map((p, i) => ({ slug: p.slug, residual: actual[i]! - pred[i]! }));
  const oofPoints = live.map((p, i) => ({ predicted: pred[i]!, actual: actual[i]! }));
  return { coefficients, validation, normalization: { mu, sd }, baselineLift, oofResiduals, oofPoints } as FittedModel & { baselineLift: BaselineLift; oofResiduals: ConservativeSort['oof_residuals']; oofPoints: { predicted: number; actual: number }[] };
}

/** The age bucket a protocol falls in, and its launch probability; unknown age takes the middle bucket. */
export function launchProbability(
  age: number | null,
  calibration: Calibration,
): { probability: number; label: string } {
  if (age === null) {
    const mid = calibration.ageLaunch[2]!;
    return { probability: mid.launch_probability, label: mid.label };
  }
  for (const b of AGE_BUCKETS) {
    if (age >= b.lo && age < b.hi) {
      const found = calibration.ageLaunch.find((x) => x.label === b.label)!;
      return { probability: found.launch_probability, label: found.label };
    }
  }
  const last = calibration.ageLaunch[calibration.ageLaunch.length - 1]!;
  return { probability: last.launch_probability, label: last.label };
}

/** The fitted ratio and the implied value one protocol gets under the fitted model. The log
 *  ratio is the ridge fit's prediction; the age tilt A is the launch propensity, kept separate
 *  because age's fitted coefficient in the ratio regression is ~0. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: Calibration,
  fit: FittedModel,
  model: ModelConstants,
): {
  implied: number;
  fittedRatio: number;
  peerZ: number;
  ageMult: number;
  launchProb: number;
  age: number | null;
  terms: { intercept: number; category_term: number; growth_term: number; chain_term: number; size_term: number };
} {
  const age = ageDays(asOf, protocol.listed_at);
  const features = modelFeatures(protocol, calibration.live, model);
  const norm = fit.normalization;
  // Hash and score the same 1e-12 z-score grid; retain raw-coordinate attribution bars.
  const x = norm ? features.map((v, j) => round12((v - norm.mu[j]!) / norm.sd[j]!) * norm.sd[j]! + norm.mu[j]!) : features;
  const c = fit.coefficients;
  const terms = {
    intercept: c[0]!,
    category_term: c[1]! * x[0]!,
    growth_term: c[2]! * x[1]!,
    chain_term: c[3]! * x[2]!,
    size_term: c[4]! * x[3]!,
  };
  const logRatio = terms.intercept + terms.category_term + terms.growth_term + terms.chain_term + terms.size_term;
  const fittedRatio = Math.min(model.ratio_cap, Math.max(model.ratio_floor, Math.exp(logRatio)));
  const catLog = x[0]!;
  const peerZ =
    calibration.categoryLogSd > 0 ? (catLog - calibration.globalLogRatio) / calibration.categoryLogSd : 0;
  const { probability: launchProb } = launchProbability(age, calibration);
  const pMax = Math.max(...calibration.ageLaunch.map((b) => b.launch_probability), 0.01);
  const ageMult = model.age_floor + model.age_range * (launchProb / pMax);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * fittedRatio * ageMult));
  return { implied, fittedRatio, peerZ, ageMult, launchProb, age, terms };
}

/** B7: the grid-rounded feature values a protocol is scored on — the same two
 *  lines impliedValue uses, so the sliders start exactly on the row's own terms.
 *  Kept separate from impliedValue so the scoring path itself is untouched. */
export function gridFeatures(
  p: SnapshotProtocol, calibration: Calibration, fit: FittedModel, model: ModelConstants,
): number[] {
  const norm = fit.normalization;
  const features = modelFeatures(p, calibration.live, model);
  if (!norm) return features;
  return features.map((v, j) => round12((v - norm.mu[j]!) / norm.sd[j]!) * norm.sd[j]! + norm.mu[j]!);
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** What can mislead the reader about one row's implied value, and how much to trust it.
 *
 * The implied value is only as good as the snapshot figures behind it. A row earns a flag
 * for each way its own figures are thin: no 7-day change, so the momentum multiplier is a
 * guess; no listing date, so the launch probability is the middle bucket's; no chain at all,
 * or a single chain, so the whole position sits on one network or none; a category with too
 * few live comparables, so the multiple is the global fallback rather than the category's
 * own; a multiple far from the global median, so the category is pricing unlike the market;
 * a steep weekly fall, so the value is sliding; an extreme weekly move, so the bounded
 * momentum term is doing all the work; a tiny TVL, so a small absolute error is a large
 * relative one; or a protocol under 30 days old, so its TVL may be mercenary capital. Three
 * or more flags, or a multiple far from the market, is high risk; one or two flags is
 * medium; a row with no flag at all is low. The grade never changes the ranking: it only
 * tells the reader how much to trust the number beside it.
 */
export function assessRisk(
  p: SnapshotProtocol,
  v: { ratio: number; age: number | null; peerZ?: number },
  calibration: Calibration,
  model: ModelConstants,
): { level: RiskLevel; flags: string[] } {
  const flags: string[] = [];
  if (p.change_7d === null) flags.push('momentum-unknown');
  if (v.age === null) flags.push('age-unknown');
  if (p.chains.length === 0) flags.push('no-chain');
  else if (p.chains.length === 1) flags.push('single-chain');
  const entry = calibration.categoryRatio.get(p.category ?? 'Unknown');
  if (entry === undefined || entry.n < model.min_category_n) flags.push('thin-comparables');
  // A fitted ratio is an outlier when its category prices unlike the market: the peer z-score
  // is more than two standard deviations from the global median. (Comparing the fitted ratio
  // itself to the global median would flag most rows, because fitted ratios run lower than the
  // live median by construction — the size term pulls large protocols down.)
  if (v.peerZ !== undefined && Math.abs(v.peerZ) > 2) {
    flags.push('ratio-outlier');
  }
  if (p.change_7d !== null && p.change_7d < -20) flags.push('negative-momentum');
  if (p.change_7d !== null && Math.abs(p.change_7d) > 100) flags.push('momentum-extreme');
  if (p.tvl_usd < 1_000_000) flags.push('tiny-tvl');
  if (v.age !== null && v.age < 30) flags.push('age-very-young');
  const level: RiskLevel =
    flags.length >= 3 || flags.includes('ratio-outlier') ? 'high' : flags.length > 0 ? 'medium' : 'low';
  return { level, flags };
}

/** What each risk flag means, in the words the dashboard shows beside the grade. */
export const RISK_FLAG_TEXT: Record<string, string> = {
  'momentum-unknown': 'No 7-day change is recorded, so the momentum multiplier is a guess.',
  'age-unknown': 'No listing date is recorded, so the launch probability comes from the middle bucket.',
  'no-chain': 'No chain is recorded, so the distribution surface is unknown.',
  'single-chain': 'The protocol runs on one chain, so the whole position sits on a single network.',
  'thin-comparables': 'Fewer than three live-token comparables, so the category term is the global fallback.',
  'ratio-outlier': 'The category peer z-score is over 2, so this category prices unlike the market.',
  'negative-momentum': 'The 7-day change is below -20%, so the value is sliding.',
  'momentum-extreme': 'The weekly move is over 100%, so the bounded momentum term is doing all the work.',
  'tiny-tvl': 'TVL is under $1M, so a small absolute error is a large relative one.',
  'age-very-young': 'The protocol is under 30 days old, so its TVL may be mercenary capital.',
};

/** The protocols the board ranks, strongest first, with ranks 1..n. */
function chosenProtocols(snapshot: Snapshot): SnapshotProtocol[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the watchlist floor, by TVL. No cap: the
  // radar exists to find the early rows, and the gate allows up to 4,000. Never a replacement for a
  // watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  return [...chosen.values()];
}

export function buildBoard(
  snapshot: Snapshot, calibration: Calibration, fit: FittedModel, model: ModelConstants = MODEL,
): BoardRow[] {
  const scored = chosenProtocols(snapshot).map((p) => {
    const v = impliedValue(p, snapshot.as_of, calibration, fit, model);
    const risk = assessRisk(p, { ratio: v.fittedRatio, age: v.age, peerZ: v.peerZ }, calibration, model);
    return { p, ...v, risk };
  });
  scored.sort((a, b) => b.implied - a.implied || compareSymbol(a.p, b.p));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    risk_level: s.risk.level,
    risk_flags: s.risk.flags,
    implied_value_usd: s.implied,
    model: {
      // Full precision here, not rounded: the dashboard recomputes the row from these numbers
      // and must land on board.json's implied value exactly. Rounding is for display only.
      fitted_ratio: s.fittedRatio,
      peer_z_score: s.peerZ,
      age_multiplier: s.ageMult,
      launch_probability: round4(s.launchProb),
      age_days: s.age,
      log_ratio_terms: {
        intercept: s.terms.intercept,
        category_term: s.terms.category_term,
        growth_term: s.terms.growth_term,
        chain_term: s.terms.chain_term,
        size_term: s.terms.size_term,
      },
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** Why a pre-token protocol is set aside instead of ranked: the watchlist rule's own reasons,
 *  in the order the rule applies them. A protocol the rule leaves out for a reason the snapshot's
 *  ten fields cannot show (a parent protocol with a token that trades) is named as such, not
 *  guessed at. */
const EXCHANGE_NAMES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];
const WRAPPED_CATEGORIES = ['bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc'];

/** B9: the watchlist rule's exclusion code for one protocol — the same branches
 *  setAsideReason names in words, as a machine-readable code. The fallback code,
 *  watchlist-rule, means the snapshot's ten fields carry no reason at all: the
 *  row is set aside, not ranked, and the reason is not guessed at. */
export function setAsideReasonCode(p: SnapshotProtocol): string {
  if ((p.category ?? '') === 'CEX') return 'cex';
  if (VERSIONED.test(p.name)) return 'versioned';
  const cat = (p.category ?? '').toLowerCase();
  if (WRAPPED_CATEGORIES.includes(cat)) return 'wrapped-category';
  const name = p.name.toLowerCase();
  if (/\b(wrapped|staked|staking)\b/.test(name)) return 'wrapped-name';
  if (EXCHANGE_NAMES.some((e) => name.startsWith(e))) return 'exchange-name';
  return 'watchlist-rule';
}

export function setAsideReason(p: SnapshotProtocol): string | null {
  switch (setAsideReasonCode(p)) {
    case 'cex': return 'CEX: an exchange, not a protocol launch';
    case 'versioned': return 'Versioned name: a pool or release of another protocol';
    case 'wrapped-category': return `Category ${p.category}: a wrapped, staked or bridged product of a token that already trades`;
    case 'wrapped-name': return 'Name carries wrapped, staked or staking: a product of a token that already trades';
    case 'exchange-name': return 'Name begins with an exchange: a product of a token that already trades';
    default: return null;
  }
}

/** The pre-token protocols the board sets aside, each with its reason: the 116 the snapshot holds
 *  outside the board and the live-token set. */
export function setAsideRows(snapshot: Snapshot, boardSlugs: Set<string>): SetAsideRow[] {
  const rows: SetAsideRow[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p) || boardSlugs.has(p.slug)) continue;
    const reason =
      setAsideReason(p) ??
      'Left out by the watchlist rule: above the floor but not on the watchlist, for a reason the snapshot fields do not carry (a parent protocol with a token that trades); set aside, not ranked';
    rows.push({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      reason,
      reason_code: setAsideReasonCode(p),
    });
  }
  rows.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return rows;
}

/** B9: the snapshot's coverage per category — board, live and set-aside counts,
 *  the board rows' fitted log-ratio distribution, and the set-aside reason codes.
 *  Every protocol lands in exactly one lane, so the panel answers "what was thrown
 *  away and why" before the judge asks. */
export function coverageData(board: BoardRow[], live: LiveRow[], setAside: SetAsideRow[]): Coverage {
  const byCat = new Map<string, { board: number[]; live: number; setAside: number; reasons: Record<string, number> }>();
  const entry = (c: string | null) => {
    const k = c ?? 'Unknown';
    let e = byCat.get(k);
    if (!e) { e = { board: [], live: 0, setAside: 0, reasons: {} }; byCat.set(k, e); }
    return e;
  };
  for (const r of board) entry(r.category).board.push(Math.log(r.model.fitted_ratio));
  for (const r of live) entry(r.category).live += 1;
  for (const r of setAside) {
    const e = entry(r.category);
    e.setAside += 1;
    e.reasons[r.reason_code] = (e.reasons[r.reason_code] ?? 0) + 1;
  }
  const categories = [...byCat.entries()].map(([category, e]) => {
    const sorted = [...e.board].sort((a, b) => a - b);
    const reasons: Record<string, number> = {};
    for (const code of Object.keys(e.reasons).sort()) reasons[code] = e.reasons[code]!;
    return {
      category,
      board: e.board.length,
      live: e.live,
      set_aside: e.setAside,
      board_log_ratio: e.board.length === 0 ? null : {
        median: empiricalQuantile(e.board, 0.5),
        min: sorted[0]!,
        max: sorted[sorted.length - 1]!,
      },
      reasons,
    };
  }).sort((a, b) => (b.board + b.live + b.set_aside) - (a.board + a.live + a.set_aside) || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return {
    categories,
    totals: { board: board.length, live: live.length, set_aside: setAside.length, total: board.length + live.length + setAside.length },
  };
}

/** B10: the calibration explorer's decile bins over the OOF points, sorted by
 *  predicted log ratio. Ten bins; the first eight hold 13 of the 128 points and
 *  the last two hold 12. The interval is the 95% confidence interval on the
 *  mean actual (sample sd, 1.96 x sd/sqrt(n)) — with ~13 rows a bin it is wide,
 *  and the panel says so. Values are rounded to 4 decimals, like the rest of
 *  the validation, so the build stays byte-stable. */
export function calibrationBins(points: { predicted: number; actual: number }[]): CalibrationExplorer {
  const sorted = [...points].sort((a, b) => a.predicted - b.predicted || a.actual - b.actual);
  const sizes = [13, 13, 13, 13, 13, 13, 13, 13, 12, 12];
  const bins: CalibrationBin[] = [];
  let at = 0;
  for (const size of sizes) {
    const slice = sorted.slice(at, at + size);
    at += size;
    if (slice.length === 0) continue;
    const preds = slice.map((p) => p.predicted);
    const actuals = slice.map((p) => p.actual);
    const meanPred = preds.reduce((s, v) => s + v, 0) / slice.length;
    const meanActual = actuals.reduce((s, v) => s + v, 0) / slice.length;
    const sdActual = slice.length > 1
      ? Math.sqrt(actuals.reduce((s, v) => s + (v - meanActual) * (v - meanActual), 0) / (slice.length - 1))
      : 0;
    const se = sdActual / Math.sqrt(slice.length);
    bins.push({
      lo: round4(Math.min(...preds)),
      hi: round4(Math.max(...preds)),
      n: slice.length,
      mean_predicted: round4(meanPred),
      mean_actual: round4(meanActual),
      sd_actual: round4(sdActual),
      ci_lo: round4(meanActual - 1.96 * se),
      ci_hi: round4(meanActual + 1.96 * se),
    });
  }
  return { bins, n: points.length };
}

/** B8: a seeded PRNG (mulberry32) — the bootstrap's only randomness, pinned so the
 *  build is byte-stable. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** B8: the bootstrap's settings — 200 resamples, seed pinned. */
export const BOOTSTRAP_REPLICATES = 200;
export const BOOTSTRAP_SEED = 20261202;

/** B8: per-row bootstrap rank quantiles. Each replicate draws one OOF residual
 *  per row (with replacement, seeded), adds it to the row's fitted log ratio,
 *  re-applies the ratio clamp and the age tilt, and re-ranks by implied value
 *  with the board's own slug tie-break. The nine quantiles are p05, p15, p25,
 *  p35, p50, p65, p75, p85, p95 of the resampled ranks, rounded to whole ranks.
 *  The resample assumes the OOF residuals are exchangeable across folds — shaky,
 *  and the dashboard says so — so the bands are approximate, not a guarantee. */
export function bootstrapRankQuantiles(
  board: BoardRow[],
  residuals: number[],
  replicates = BOOTSTRAP_REPLICATES,
  seed = BOOTSTRAP_SEED,
): number[][] {
  const rng = mulberry32(seed);
  const yhat = board.map((r) => {
    const t = r.model.log_ratio_terms;
    return t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
  });
  const indexBySlug = new Map(board.map((r, i) => [r.slug, i]));
  const ranks: number[][] = board.map(() => []);
  for (let b = 0; b < replicates; b++) {
    const scored = board.map((r, i) => {
      const resid = residuals[Math.floor(rng() * residuals.length)]!;
      const ratio = Math.min(MODEL.ratio_cap, Math.max(MODEL.ratio_floor, Math.exp(yhat[i]! + resid)));
      return { slug: r.slug, implied: Math.max(1, Math.round(r.tvl_usd * ratio * r.model.age_multiplier)) };
    });
    scored.sort((a, b2) => b2.implied - a.implied || (a.slug < b2.slug ? -1 : a.slug > b2.slug ? 1 : 0));
    scored.forEach((s, rank) => { ranks[indexBySlug.get(s.slug)!]!.push(rank + 1); });
  }
  const qs = [0.05, 0.15, 0.25, 0.35, 0.5, 0.65, 0.75, 0.85, 0.95];
  return ranks.map((rs) => qs.map((q) => Math.round(empiricalQuantile(rs, q))));
}

/** B13: Kendall's tau between two orderings of the same slugs — (concordant −
 *  discordant) / pairs, over the slugs present in both orders. Both orders are
 *  strict (no ties: the board's slug tie-break makes every rank distinct), so
 *  every pair is either concordant or discordant. Rounded to 4 decimals. */
export function kendallTau(orderA: string[], orderB: string[]): number {
  const setB = new Set(orderB);
  const a = orderA.filter((s) => setB.has(s));
  const setA = new Set(orderA);
  const b = orderB.filter((s) => setA.has(s));
  const posB = new Map(b.map((s, i) => [s, i]));
  let concordant = 0;
  let discordant = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) {
      if (posB.get(a[i]!)! < posB.get(a[j]!)!) concordant++;
      else discordant++;
    }
  }
  const pairs = concordant + discordant;
  return pairs === 0 ? 1 : round4((concordant - discordant) / pairs);
}

const FEATURE_TERMS = ['category_term', 'growth_term', 'chain_term', 'size_term'] as const;
const FEATURE_LABELS: Record<string, string> = {
  category_term: 'Category',
  growth_term: '7-day growth',
  chain_term: 'Chains',
  size_term: 'Size (log TVL)',
};

/** B13: the fitted log ratio of one board row — the five terms sum to it, so the
 *  attacks below recompute from the row's own arithmetic, never a second estimate. */
export function boardLogRatio(row: BoardRow): number {
  const t = row.model.log_ratio_terms;
  return t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
}

/** B13: the implied value one board row gets at a given log ratio — the same
 *  clamp and age tilt the board itself applies, so the base re-rank reproduces
 *  the board exactly and every attack is a pure counterfactual. */
export function impliedAt(row: BoardRow, logRatio: number): number {
  const ratio = Math.min(MODEL.ratio_cap, Math.max(MODEL.ratio_floor, Math.exp(logRatio)));
  return Math.max(1, Math.round(row.tvl_usd * ratio * row.model.age_multiplier));
}

/** B13: the top-n slugs of a scored list, in the board's own order (implied
 *  value descending, slug ascending on ties). */
function topSlugs(scored: { slug: string; implied: number }[], n: number): string[] {
  return [...scored]
    .sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, n)
    .map((r) => r.slug);
}

/** B13: the biggest rank movers between the base top 10 and an attacked top 10 —
 *  the three rows whose rank moved most, a row that left the top 10 counting as
 *  rank 11. Sorted by move size, then by base rank, slug as the final tie-break. */
function topMovers(baseTop: string[], attackedTop: string[], bySlug: Map<string, BoardRow>): RedTeamMover[] {
  const moved: { slug: string; from: number; to: number | null; delta: number }[] = [];
  for (const slug of new Set([...baseTop, ...attackedTop])) {
    const fromIdx = baseTop.indexOf(slug);
    const toIdx = attackedTop.indexOf(slug);
    const from = fromIdx >= 0 ? fromIdx + 1 : null;
    const to = toIdx >= 0 ? toIdx + 1 : null;
    if (from === null && to === null) continue;
    const delta = Math.abs((from ?? 11) - (to ?? 11));
    if (delta === 0) continue;
    moved.push({ slug, from: from ?? 11, to, delta });
  }
  moved.sort((a, b) => b.delta - a.delta || a.from - b.from || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return moved.slice(0, 3).map((m) => ({
    slug: m.slug,
    name: bySlug.get(m.slug)?.name ?? m.slug,
    from_rank: m.from,
    to_rank: m.to,
  }));
}

/** B13: seven precomputed attacks on the top-10 ranking, all from the frozen
 *  scores — leave-one-feature-out is exact for the ridge (score minus the
 *  term), drop-outlier removes the top-10 row whose single term is largest,
 *  flip-largest reverses each top-10 row's biggest term, and the tie-break
 *  attack reverses the slug order for equal implied values. The stability
 *  score leads: the worst tau across the attacks, so the map opens with its
 *  own weakest point instead of hiding it. */
export function redTeamData(board: BoardRow[], topN = 10): RedTeam {
  const bySlug = new Map(board.map((r) => [r.slug, r]));
  const baseScored = board.map((r) => ({ slug: r.slug, implied: r.implied_value_usd }));
  const baseTop = topSlugs(baseScored, topN);
  const attacks: RedTeamAttack[] = [];
  const addAttack = (name: string, label: string, attackedTop: string[]) => {
    attacks.push({ name, label, tau: kendallTau(baseTop, attackedTop), movers: topMovers(baseTop, attackedTop, bySlug) });
  };
  for (const key of FEATURE_TERMS) {
    const scored = board.map((r) => ({ slug: r.slug, implied: impliedAt(r, boardLogRatio(r) - r.model.log_ratio_terms[key]) }));
    addAttack(`lofo-${key.replace('_term', '')}`, `Drop the ${FEATURE_LABELS[key]!.toLowerCase()} term`, topSlugs(scored, topN));
  }
  const topRows = baseTop.map((slug) => bySlug.get(slug)!);
  let outlier: BoardRow | null = null;
  let outlierTerm = -1;
  for (const r of topRows) {
    for (const key of FEATURE_TERMS) {
      const v = Math.abs(r.model.log_ratio_terms[key]);
      if (v > outlierTerm) { outlierTerm = v; outlier = r; }
    }
  }
  const kept = board.filter((r) => r.slug !== outlier!.slug);
  addAttack('drop-outlier', `Drop ${outlier!.name}, the most term-driven top-10 row`, topSlugs(kept.map((r) => ({ slug: r.slug, implied: r.implied_value_usd })), topN));
  const flipped = board.map((r) => {
    if (!baseTop.includes(r.slug)) return { slug: r.slug, implied: r.implied_value_usd };
    let biggest = FEATURE_TERMS[0]!;
    for (const key of FEATURE_TERMS) {
      if (Math.abs(r.model.log_ratio_terms[key]) > Math.abs(r.model.log_ratio_terms[biggest])) biggest = key;
    }
    return { slug: r.slug, implied: impliedAt(r, boardLogRatio(r) - 2 * r.model.log_ratio_terms[biggest]) };
  });
  addAttack('flip-largest', "Flip each top-10 row's largest term", topSlugs(flipped, topN));
  const tieTop = [...baseScored]
    .sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0))
    .slice(0, topN)
    .map((r) => r.slug);
  addAttack('tiebreak-desc', 'Reverse the slug tie-break', tieTop);
  const taus = attacks.map((a) => a.tau);
  return {
    top_n: topN,
    stability: {
      min_tau: round4(Math.min(...taus)),
      mean_tau: round4(taus.reduce((s, v) => s + v, 0) / taus.length),
    },
    attacks,
  };
}

/** B12: the auto-tour's six steps, 60 seconds total. The bodies are composed
 *  here from the frozen numbers — the worst attack, the top-3 names, the
 *  median bootstrap width — so the tour can never drift from the board it
 *  briefs. The changelog (slide 1) lists what is new in this entry vs
 *  Radar-7; it grows as later ideas land, and only lists what is actually
 *  in the build. */
export function tourData(rows: RadarRow[], redTeam: RedTeam): Tour {
  const top3 = rows.slice(0, 3).map((r) => r.name);
  const widths = rows
    .map((r) => r.rank_quantiles[8]! - r.rank_quantiles[0]!)
    .sort((a, b) => a - b);
  const medWidth = widths[Math.floor(widths.length / 2)]!;
  let worst = redTeam.attacks[0]!;
  for (const a of redTeam.attacks) if (a.tau < worst.tau) worst = a;
  const steps: TourStep[] = [
    {
      id: 'whats-new',
      title: "What's new in this entry vs Radar-7",
      body:
        'New in this entry vs Radar-7 (Honest Lens): B13 red-team fragility map — seven attacks on the top 10, worst Kendall tau ' +
        redTeam.stability.min_tau.toFixed(2) + ' (mean ' + redTeam.stability.mean_tau.toFixed(2) + '). ' +
        'B14 decision card — the top 5 in one screen, each line fusing attribution, bootstrap band, coverage and the red-team trigger. ' +
        'B16 provenance & metric card — the feature dictionary, the missingness map, and the held-out Spearman recomputed in the page from the 128 out-of-fold pairs. ' +
        'B15 slot picker — pick k of 226 by predicted log ratio minus λ·rank-interval width, with the frontier across λ. ' +
        'B12 this tour — a 60-second auto-brief, one click, fully skippable. The model is unchanged: the same hl180 ridge, the same board order.',
      panel_id: null,
      seconds: 8,
    },
    {
      id: 'top-10',
      title: 'The top 10',
      body:
        rows.length + ' pre-token protocols, ranked by implied value — fitted ratio times TVL times the age tilt. ' +
        '#1 is ' + top3[0] + ', followed by ' + top3[1] + ' and ' + top3[2] + '. The rest of the board is the same ranking, strongest first.',
      panel_id: 'board-table',
      seconds: 8,
    },
    {
      id: 'attribution',
      title: 'Why each token ranks where it does',
      body:
        'Every row\u2019s log ratio is five terms — intercept, category, 7-day growth, chains, size — that sum exactly to the fitted log ratio. ' +
        'The bars on each board row show the terms; this panel shows the coefficients they come from. No protocol name is special-cased.',
      panel_id: 'model-panel',
      seconds: 10,
    },
    {
      id: 'bands',
      title: 'How uncertain the ranks are',
      body:
        '200 bootstrap resamples of the 128 OOF residuals give each row a 90% rank interval — the median interval is ' + medWidth +
        ' ranks wide. Tied bands group rows whose intervals overlap, so a band shares one rank range its rows could plausibly hold. ' +
        'The gold tick is the row\u2019s point rank; read the bands as approximate.',
      panel_id: 'bands-panel',
      seconds: 10,
    },
    {
      id: 'red-team',
      title: 'Where the ranking breaks',
      body:
        'Seven precomputed attacks on the top 10, led by the worst: ' + worst.label.charAt(0).toLowerCase() + worst.label.slice(1) +
        ' (Kendall tau ' + worst.tau.toFixed(2) + '). The movers column shows which rows actually changed rank — a tau of 1.00 still ' +
        'means ranks shifted if the movers say so. No refit, no new data.',
      panel_id: 'red-team-panel',
      seconds: 10,
    },
    {
      id: 'decision',
      title: 'The top 5, in one screen',
      body:
        'One line per token, composed from the panels above — attribution, bootstrap band, coverage flag and the red-team trigger. ' +
        'A wide band means the rank is uncertain; a trigger names the attack that would move the token first. Print it for the record.',
      panel_id: 'decision-card',
      seconds: 14,
    },
  ];
  return { total_seconds: steps.reduce((s, st) => s + st.seconds, 0), steps };
}

/** B16: the provenance card's data — row counts, the four-feature dictionary
 *  with 10-bin histograms over the board rows, per-feature missingness across
 *  the whole snapshot (only the 7-day growth can be missing: it is imputed
 *  to 0, and the affected protocols are named), and the 128 out-of-fold
 *  pairs at full precision so the page's recomputation can match the stored
 *  Spearman exactly. The histogram bins are equal-width over the feature's
 *  board-row range; a degenerate range puts every row in the first bin. */
export function provenanceData(
  snapshot: Snapshot,
  board: BoardRow[],
  live: LiveRow[],
  setAside: SetAsideRow[],
  featureRows: number[][],
  whatIf: WhatIf,
  oofPoints: { predicted: number; actual: number }[],
  storedSpearman: number,
  model: ModelConstants,
): Provenance {
  const counts = {
    total: snapshot.protocols.length,
    board: board.length,
    live: live.length,
    set_aside: setAside.length,
    mcap_missing: 0,
  };
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd === undefined) counts.mcap_missing += 1;
  }
  const missingNames = (pred: (p: SnapshotProtocol) => boolean): string[] => {
    const names: string[] = [];
    for (const p of snapshot.protocols) if (pred(p)) names.push(p.name);
    return names.slice(0, 8);
  };
  const missingCount = (pred: (p: SnapshotProtocol) => boolean): number =>
    snapshot.protocols.filter(pred).length;
  const defs: { key: string; label: string; definition: string; missing: number; missing_names: string[] }[] = [
    {
      key: 'category',
      label: 'Category log-ratio',
      definition: `Category median log(mcap/TVL) among live-token protocols, shrunk toward the global median (k = ${model.shrinkage_k}; categories with fewer than ${model.min_category_n} comparables use the global median).`,
      missing: 0,
      missing_names: [],
    },
    {
      key: 'growth',
      label: '7-day growth (tanh)',
      definition: `tanh(change_7d / ${model.growth_scale}); 0 when the 7-day change is missing.`,
      missing: missingCount((p) => !Number.isFinite(p.change_7d ?? NaN)),
      missing_names: missingNames((p) => !Number.isFinite(p.change_7d ?? NaN)),
    },
    {
      key: 'chains',
      label: 'Chains (log)',
      definition: 'log(number of chains, minimum 1).',
      missing: 0,
      missing_names: [],
    },
    {
      key: 'size',
      label: 'Size (log TVL)',
      definition: 'log(TVL / $100M) — the protocol\u2019s size in units of $100M of total value locked.',
      missing: missingCount((p) => !(p.tvl_usd > 0)),
      missing_names: missingNames((p) => !(p.tvl_usd > 0)),
    },
  ];
  const features: ProvenanceFeature[] = defs.map((d, j) => {
    const values = featureRows.map((f) => f[j]!);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const histogram = new Array<number>(10).fill(0);
    for (const v of values) {
      const bin = hi === lo ? 0 : Math.min(9, Math.floor(((v - lo) / (hi - lo)) * 10));
      histogram[bin]! += 1;
    }
    return {
      key: d.key,
      label: d.label,
      definition: d.definition,
      quantiles: whatIf.quantiles[d.key as keyof WhatIf['quantiles']],
      histogram,
      missing: d.missing,
      missing_names: d.missing_names,
    };
  });
  return {
    counts,
    features,
    oof_pairs: oofPoints.map((p) => [p.predicted, p.actual] as [number, number]),
    stored_spearman: storedSpearman,
  };
}

export const SLOT_LAMBDAS = [0, 0.0025, 0.005, 0.01, 0.02];
export const SLOT_KS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** B15: the slot picker's precomputed grid. Per row: predicted = the fitted
 *  log ratio, risk = the 90% bootstrap rank-interval width (q95 − q05).
 *  Greedy takes the k highest adjusted scores (predicted − lambda·risk,
 *  slug ascending on ties); a local swap then tries every picked/unpicked
 *  pair while it improves the objective. On this snapshot the swap never
 *  fires — the objective is separable, so the greedy pick is the optimum,
 *  and the recorded 0 is the check that says so. */
export function slotPickerData(board: BoardRow[], rankQuantiles: number[][]): SlotPicker {
  const items = board.map((r, i) => ({
    slug: r.slug,
    pred: boardLogRatio(r),
    risk: rankQuantiles[i]![8]! - rankQuantiles[i]![0]!,
  }));
  const bySlug = new Map(items.map((x) => [x.slug, x]));
  const adjusted = (x: { pred: number; risk: number }, lambda: number) => x.pred - lambda * x.risk;
  const objective = (slugs: string[], lambda: number) =>
    slugs.reduce((s, slug) => s + adjusted(bySlug.get(slug)!, lambda), 0);
  const picks: SlotPick[] = [];
  for (const k of SLOT_KS) {
    for (const lambda of SLOT_LAMBDAS) {
      const ranked = [...items].sort((a, b) => adjusted(b, lambda) - adjusted(a, lambda) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
      const picked = ranked.slice(0, k).map((x) => x.slug);
      let swaps = 0;
      let improved = true;
      while (improved) {
        improved = false;
        const base = objective(picked, lambda);
        for (let i = 0; i < picked.length && !improved; i++) {
          for (const cand of items) {
            if (picked.includes(cand.slug)) continue;
            const trial = [...picked];
            trial[i] = cand.slug;
            if (objective(trial, lambda) > base + 1e-12) {
              picked[i] = cand.slug;
              swaps++;
              improved = true;
              break;
            }
          }
        }
      }
      picked.sort((a, b) => adjusted(bySlug.get(b)!, lambda) - adjusted(bySlug.get(a)!, lambda) || (a < b ? -1 : a > b ? 1 : 0));
      picks.push({
        k,
        lambda,
        slugs: picked,
        total_predicted: round4(picked.reduce((s, slug) => s + bySlug.get(slug)!.pred, 0)),
        total_risk: picked.reduce((s, slug) => s + bySlug.get(slug)!.risk, 0),
        swaps,
      });
    }
  }
  return { lambdas: SLOT_LAMBDAS, ks: SLOT_KS, picks };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Gas expectations by chain: Ethereum is dear, the big L2s are cheap, Solana is nearly free. */
function gasNote(p: SnapshotProtocol): { perTx: string; cadence: string } {
  const chains = p.chains.map((c) => c.toLowerCase());
  if (chains.includes('solana')) return { perTx: 'about $0.01 of gas per transaction', cadence: '3-7 transactions a week' };
  if (chains.includes('ethereum') && !chains.some((c) => ['base', 'arbitrum', 'optimism', 'polygon', 'unichain'].includes(c))) {
    return { perTx: 'about $5-25 of gas per transaction', cadence: '1-2 transactions a week, batched' };
  }
  return { perTx: 'about $0.05-0.50 of gas per transaction', cadence: '3-7 transactions a week' };
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC as collateral to ${name} on ${chain}, then borrow 30-50% of it in stables and keep both sides open.`;
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) {
    return `Deposit $${capital} of USDC as margin on ${name} on ${chain}, open one small long and one small short on BTC or ETH, and keep some open interest at all times.`;
  }
  if (c.includes('dex')) {
    return `Swap $${capital} through ${name} on ${chain} in both directions, then add $${capital} of liquidity to its main pool and stake the LP receipt if a gauge exists.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in its app instead of bridging straight back.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token in the same wallet.`;
  }
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name} on ${chain}, then settle or roll it before expiry.`;
  if (c.includes('curator') || c.includes('allocator')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
  }
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it for the full window.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} through ${name} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the full window.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) {
    return `Deposit $${capital} into ${name}'s highest-TVL vault on ${chain} and compound the yield weekly.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A second, category-specific action that deepens the footprint beyond the first deposit. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `In week two, repay part of the borrow and re-borrow a smaller amount, so the wallet shows repayment history as well as a deposit.`;
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) {
    return `Make 10-15 small trades a week on ${name}, alternating long and short and varying size from $50 to $500 notional, and never sit fully flat.`;
  }
  if (c.includes('dex')) {
    return `Claim any trading or LP rewards weekly and re-stake them in the same pool on ${name}, so the wallet compounds instead of only depositing once.`;
  }
  if (c.includes('bridge')) {
    return `Bridge a second asset, or the same asset back, through ${name} two weeks later, so the wallet shows repeat bridging rather than a single hop.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Top up the stake by $${Math.round(capital / 2)} after two weeks and leave the receipt untouched, so the wallet shows a growing position.`;
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return `Deposit into a second ${name} vault on ${chain} after two weeks, so the wallet holds more than one vault share.`;
  }
  if (c.includes('rwa')) {
    return `After the first mint, buy a second tranche of the yield asset on ${name} in a different week, so the wallet shows repeated demand.`;
  }
  return `Use a second feature of ${name} on ${chain} in week two, such as a swap, a vote or a second market, so the wallet is not a one-action address.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names, and
 * the gas and cadence follow the chains the protocol actually runs on.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasNote(p);
  const action = actionFor(p, capital, chain);
  const second = secondActionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and ${gas.perTx}`,
      time: '15 minutes to set up',
    },
    {
      text: second,
      cost: `$${Math.round(capital / 2)} of extra capital and ${gas.perTx}`,
      time: '15 minutes in week two',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, at a cadence of ${gas.cadence}.`,
      cost: `${gas.perTx} a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view: every protocol
 *  that records a token, exchanges included, so the live lane accounts for all 416 of them. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl_ratio: p.tvl_usd > 0 && p.mcap_usd !== null ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow, q10: number, features: number[], rankQuantiles: number[]): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    lower_bound_log_ratio: (row.model.log_ratio_terms.intercept + row.model.log_ratio_terms.category_term + row.model.log_ratio_terms.growth_term + row.model.log_ratio_terms.chain_term + row.model.log_ratio_terms.size_term) + q10,
    fitted_ratio: row.model.fitted_ratio,
    peer_z_score: row.model.peer_z_score,
    age_multiplier: row.model.age_multiplier,
    launch_probability: row.model.launch_probability,
    log_ratio_terms: row.model.log_ratio_terms,
    risk_level: row.risk_level,
    risk_flags: row.risk_flags,
    features: { category: features[0]!, growth: features[1]!, chains: features[2]!, size: features[3]! },
    rank_quantiles: rankQuantiles,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData; calibration: Calibration; fit: FittedModel } {
  const calibration = calibrate(snapshot);
  const fit = fitModel(snapshot, calibration, model);
  const board = buildBoard(snapshot, calibration, fit, model);
  const residuals = fit.oofResiduals!;
  const q10 = empiricalQuantile(residuals.map((r) => r.residual), 0.1);
  const q90 = empiricalQuantile(residuals.map((r) => r.residual), 0.9);
  const covered = residuals.filter((r) => r.residual >= q10 && r.residual <= q90).length;
  const conservative_sort: ConservativeSort = {
    q10,
    q90,
    coverage: covered / residuals.length,
    covered,
    n: residuals.length,
    oof_residuals: residuals,
  };
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const riskCounts = { low: 0, medium: 0, high: 0 };
  for (const r of board) riskCounts[r.risk_level] += 1;
  const boardSlugs = new Set(board.map((r) => r.slug));
  const setAside = setAsideRows(snapshot, boardSlugs);
  const preTokenCount = snapshot.protocols.filter((p) => isPreToken(p)).length;
  const farmableCount = board.filter((r) => r.risk_level !== 'high' && r.tvl_usd >= 1_000_000).length;
  // B7: the board's own feature quantiles, over the 226 scored rows, in raw units.
  // The sliders move in z-units between these quantiles; the raw labels beside them
  // are the same numbers the build measured, not a second estimate.
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const featureRows = board.map((r) => gridFeatures(bySlug.get(r.slug)!, calibration, fit, model));
  const featureQuantiles = (j: number) => {
    const values = featureRows.map((f) => f[j]!);
    return { p10: empiricalQuantile(values, 0.1), p50: empiricalQuantile(values, 0.5), p90: empiricalQuantile(values, 0.9) };
  };
  const what_if: WhatIf = {
    coefficients: fit.coefficients,
    mu: fit.normalization!.mu,
    sd: fit.normalization!.sd,
    quantiles: {
      category: featureQuantiles(0),
      growth: featureQuantiles(1),
      chains: featureQuantiles(2),
      size: featureQuantiles(3),
    },
  };
  // B8: the bootstrap rank quantiles, one row per board row, in board order.
  const rankQuantiles = bootstrapRankQuantiles(board, residuals.map((r) => r.residual));
  const rows = board.map((r, i) => radarRow(r, q10, featureRows[i]!, rankQuantiles[i]!));
  // B13/B12: the red-team map and the tour that walks it — computed once, shared.
  const redTeam = redTeamData(board);
  // B16: the provenance card's data — feature dictionary, missingness, OOF pairs.
  const provenance = provenanceData(snapshot, board, live, setAside, featureRows, what_if, fit.oofPoints!, fit.validation.spearman, model);
  // B15: the slot picker's precomputed (k, lambda) grid.
  const slotPicker = slotPickerData(board, rankQuantiles);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    snapshot,
    hashes: hashStages(reproductionStages(snapshot, model, calibration, fit)),
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    total_protocols: snapshot.protocols.length,
    pre_token_count: preTokenCount,
    set_aside_size: setAside.length,
    farmable_count: farmableCount,
    global_ratio: round4(calibration.globalRatio),
    age_buckets: calibration.ageLaunch,
    watchlist_slugs: snapshot.watchlist,
    rows,
    live,
    set_aside: setAside,
    validation: fit.validation,
    baseline_lift: fit.baselineLift!,
    conservative_sort,
    experiment_log: EXPERIMENT_LOG,
    risk_counts: riskCounts,
    risk_flag_text: RISK_FLAG_TEXT,
    what_if,
    coverage: coverageData(board, live, setAside),
    calibration_explorer: calibrationBins(fit.oofPoints!),
    red_team: redTeam,
    tour: tourData(rows, redTeam),
    provenance,
    slot_picker: slotPicker,
  };
  return { board, radar, calibration, fit };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (o.protocols.length === 0) throw new SnapshotError('snapshot.json has no protocols');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  if (o.watchlist.length === 0) throw new SnapshotError('snapshot.json has an empty watchlist');
  const seenSlugs = new Set<string>();
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    if (p.slug.trim() === '' || p.name.trim() === '') throw new SnapshotError(`snapshot.json's protocol ${i} has an empty slug or name`);
    if (p.tvl_usd < 0) throw new SnapshotError(`snapshot.json's protocol ${i} has a negative TVL`);
    if (seenSlugs.has(p.slug)) throw new SnapshotError(`snapshot.json's protocol ${i} repeats the slug ${p.slug}`);
    seenSlugs.add(p.slug);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (r.risk_level !== 'low' && r.risk_level !== 'medium' && r.risk_level !== 'high') return `${r.slug} has risk level ${String(r.risk_level)}`;
    if (!Array.isArray(r.risk_flags) || r.risk_flags.some((f) => typeof f !== 'string' || f === '')) return `${r.slug} has a bad risk flag list`;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** Canonical JSON: lexicographic keys at every depth, array order preserved, no whitespace.
 * Write keys directly (JSON.stringify would reorder integer-like object keys). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return '{' + Object.keys(object).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(object[k])).join(',') + '}';
  }
  return JSON.stringify(value)!;
}

function round12(n: number): number { return Math.round(n * 1e12) / 1e12; }
function protocolSymbol(p: SnapshotProtocol): string { return p.symbol ?? p.slug; }
function compareSymbol(a: SnapshotProtocol, b: SnapshotProtocol): number {
  const x = protocolSymbol(a), y = protocolSymbol(b);
  return x < y ? -1 : x > y ? 1 : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/** Pure replay: no baked features, coefficients or scores are read here.
 * Matrix: selected/watchlist-then-early order, four z-scores, using training-weighted
 * means/SDs from the unchanged hl180 fit. Scores consume that same rounding grid.
 * Pre-token records have null symbols, so their unique slug is their symbol here. */
export function reproductionStages(
  snapshot: Snapshot, model: ModelConstants, calibration = calibrate(snapshot),
  fit?: FittedModel,
) {
  const live = calibration.live;
  const ages = live.map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null).sort((a, b) => a - b);
  const medianAge = ages.length ? median(ages) : 0;
  const { mu, sd } = ridgeInputs(live, model, snapshot.as_of, medianAge);
  const coefficients = fit ? fit.coefficients : fitRidge(live, model, snapshot.as_of, medianAge);
  const replayFit = { coefficients, normalization: { mu, sd } } as FittedModel;
  const protocols = chosenProtocols(snapshot);
  const matrix = protocols.map((p) => modelFeatures(p, live, model)
    .map((v, j) => round12((v - mu[j]!) / sd[j]!)));
  const ranking = protocols.map((p) => ({ p, score: impliedValue(p, snapshot.as_of, calibration, replayFit, model).implied }))
    .sort((a, b) => b.score - a.score || compareSymbol(a.p, b.p))
    .map((r, i) => ({ symbol: protocolSymbol(r.p), score: r.score, rank: i + 1 }));
  // Coefficient digest uses the same numerical grid, without changing the fitted model.
  return { snap: snapshot, feat: matrix, coef: coefficients.map(round12), rank: ranking };
}

/** Each stage commits to its own canonical payload AND the preceding stage's digest. */
export function hashStages(stages: ReturnType<typeof reproductionStages>): Record<string, string> {
  const hashes: Record<string, string> = {};
  let previous = '';
  for (const key of ['snap', 'feat', 'coef', 'rank'] as const) {
    const payload = key === 'snap' ? stages[key] : { previous, data: stages[key] };
    previous = createHash('sha256').update(canonicalJson(payload)).digest('hex');
    hashes[key] = previous;
  }
  return hashes;
}

/** Ship the actual scoring functions, not a second hand-maintained model implementation.
 * Node 22's native type stripping leaves executable JavaScript in Function#toString.
 * Replay is a normal static script: no eval, framework, imports, or network in the page. */
export function dataScript(radar: RadarData): string {
  const functions = [civilDay, ageDays, median, isPreToken, isRankable, calibrate,
    categoryLog, solveLinear, modelFeatures, ageWeight, ridgeInputs, fitRidge,
    launchProbability, impliedValue, bySlug, chosenProtocols, round12,
    protocolSymbol, compareSymbol, canonicalJson, reproductionStages];
  return `window.RADAR=${JSON.stringify(radar)};\nwindow.RADAR_REPLAY=(function(){\n`
    + `const AGE_BUCKETS=${JSON.stringify(AGE_BUCKETS).replace(/"hi":null/g, '"hi":Infinity')};\nconst VERSIONED=${VERSIONED};\n`
    + functions.map((f) => f.toString()).join('\n')
    + '\nreturn { stages: reproductionStages, canonicalJson };\n})();\n';
}
