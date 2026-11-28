// The token radar's model, version 2: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds every
// rankable pre-token protocol below the watchlist floor: the early rows the radar exists to find. A
// protocol is pre-token when its index entry records no token (no market cap, no CoinGecko id, no
// symbol); the snapshot's live-token protocols are kept apart and shown as the market's own values,
// never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures. The model calibrates itself from the
// snapshot at run time: the live-token protocols are the market's own comparables, and their
// market-cap-to-TVL ratios and their token-launch rates by age are what set the constants. No protocol
// name is ever special-cased: the same function scores every row.
//
//   R(cat)   = category multiple: the median mcap/TVL of live-token protocols in the category,
//              shrunk toward the global median (k = 5) when the category has few comparables
//              (n < 3 uses the global median outright), floored at 0.05 and capped at 2.0.
//              Global median mcap/TVL across the snapshot's live-token protocols with a positive
//              recorded market cap: 0.214. (A protocol counts as live-token when it records any of
//              mcap, gecko_id or symbol; the multiple itself uses only positive market caps, so a
//              zero market cap cannot drag the median to zero.)
//   G(7d)    = 1 + 0.25 x tanh(change_7d / 50): bounded momentum, so a +120% week cannot lift
//              the value by more than 25%, and a -60% week cannot cut it by more than 25%.
//              change_7d unknown: 0, so G = 1.
//   A(age)   = 0.65 + 0.35 x (P(age bucket) / P_max): the launch propensity of the protocol's age
//              bucket, from the snapshot's own token-launch rate by age (0-90d: 0.30, 90-365d:
//              0.34, 365-1095d: 0.45, >1095d: 0.79; P_max = 0.79). Older protocols are more likely
//              to have launched, so the factor rises with age, 0.78 to 1.00.
//   C(chains)= min(1.20, 1 + 0.05 x (n_chains - 1)) x (1.05 if Ethereum is among the chains else 1),
//              capped at 1.25: more chains means a wider distribution surface; Ethereum adds a
//              premium because its airdrops have historically been the most valuable.
//   implied  = max(1, round(tvl_usd x R x G x A x C))
//
// The launch probability P(age bucket) is also reported per row, so the reader sees the odds the model
// is pricing in. The dashboard shows the full breakdown (TVL x R x G x A x C) for every protocol.
//
// Every row also carries a risk grade (low, medium, high) and the flags behind it: the ways its own
// figures are thin (no momentum, no age, one chain, few comparables, a multiple far from the market,
// a steep fall, an extreme week, a tiny TVL, a protocol under 30 days old). The grade never changes
// the ranking; it tells the reader how much to trust the number beside it.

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

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  shrinkage_k: number;
  min_category_n: number;
  ratio_floor: number;
  ratio_cap: number;
  growth_weight: number;
  growth_scale: number;
  age_floor: number;
  age_range: number;
  chain_step: number;
  chain_cap: number;
  ethereum_bonus: number;
  total_cap: number;
}

export const MODEL: ModelConstants = {
  shrinkage_k: 5,
  min_category_n: 3,
  ratio_floor: 0.05,
  ratio_cap: 2.0,
  growth_weight: 0.25,
  growth_scale: 50,
  age_floor: 0.65,
  age_range: 0.35,
  chain_step: 0.05,
  chain_cap: 1.2,
  ethereum_bonus: 1.05,
  total_cap: 1.25,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. Large enough that most
 *  categories have a comparable in the set, so the detail drawer can show the market behind R. */
export const LIVE_ROWS = 48;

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
    base_ratio: number;
    growth_multiplier: number;
    age_multiplier: number;
    chain_multiplier: number;
    launch_probability: number;
    age_days: number | null;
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
  implied_value_usd: number;
  base_ratio: number;
  growth_multiplier: number;
  age_multiplier: number;
  chain_multiplier: number;
  launch_probability: number;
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

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_ratio: number;
  age_buckets: { label: string; launch_probability: number; count: number }[];
  watchlist_slugs: string[];
  rows: RadarRow[];
  live: LiveRow[];
  risk_counts: { low: number; medium: number; high: number };
  risk_flag_text: Record<string, string>;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a sorted array of numbers. */
function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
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
 *  follows the sealed input and no constant is a hand-picked guess. */
export interface Calibration {
  globalRatio: number;
  categoryRatio: Map<string, { median: number; n: number }>;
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
  return { globalRatio, categoryRatio, ageLaunch };
}

/** The category multiple R: the category's median mcap/TVL, shrunk toward the global median. Categories
 *  with fewer than `min_category_n` live-token comparables use the global median outright, so a single
 *  outlier cannot set the multiple for a whole category. */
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

/** The four multipliers and the implied value one protocol gets under `model`, calibrated on `snapshot`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: Calibration,
  model: ModelConstants,
): {
  implied: number;
  ratio: number;
  growthMult: number;
  ageMult: number;
  chainMult: number;
  launchProb: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const ratio = categoryRatio(protocol.category, calibration, model);
  const growth = finite(protocol.change_7d, 0);
  const growthMult = 1 + model.growth_weight * Math.tanh(growth / model.growth_scale);
  const { probability: launchProb } = launchProbability(age, calibration);
  const pMax = Math.max(...calibration.ageLaunch.map((b) => b.launch_probability), 0.01);
  const ageMult = model.age_floor + model.age_range * (launchProb / pMax);
  const nChains = protocol.chains.length;
  const chainBase = Math.min(model.chain_cap, 1 + model.chain_step * Math.max(0, nChains - 1));
  const ethBonus = protocol.chains.some((c) => c.toLowerCase() === 'ethereum') ? model.ethereum_bonus : 1;
  const chainMult = Math.min(model.total_cap, chainBase * ethBonus);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * ratio * growthMult * ageMult * chainMult));
  return { implied, ratio, growthMult, ageMult, chainMult, launchProb, age };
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
  v: { ratio: number; age: number | null },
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
  const global = calibration.globalRatio;
  if (Number.isFinite(global) && global > 0 && (v.ratio > 2 * global || v.ratio < 0.5 * global)) {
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
  'thin-comparables': 'Fewer than three live-token comparables, so the multiple is the global fallback.',
  'ratio-outlier': 'The category multiple sits far from the global median, so the category prices unlike the market.',
  'negative-momentum': 'The 7-day change is below -20%, so the value is sliding.',
  'momentum-extreme': 'The weekly move is over 100%, so the bounded momentum term is doing all the work.',
  'tiny-tvl': 'TVL is under $1M, so a small absolute error is a large relative one.',
  'age-very-young': 'The protocol is under 30 days old, so its TVL may be mercenary capital.',
};

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  calibration: Calibration,
  model: ModelConstants = MODEL,
): BoardRow[] {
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

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, calibration, model);
    const risk = assessRisk(p, v, calibration, model);
    return { p, ...v, risk };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
      base_ratio: s.ratio,
      growth_multiplier: s.growthMult,
      age_multiplier: s.ageMult,
      chain_multiplier: s.chainMult,
      launch_probability: round4(s.launchProb),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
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

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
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
export function radarRow(row: BoardRow): RadarRow {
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
    base_ratio: row.model.base_ratio,
    growth_multiplier: row.model.growth_multiplier,
    age_multiplier: row.model.age_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    launch_probability: row.model.launch_probability,
    risk_level: row.risk_level,
    risk_flags: row.risk_flags,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { board: BoardRow[]; radar: RadarData; calibration: Calibration } {
  const calibration = calibrate(snapshot);
  const board = buildBoard(snapshot, calibration, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const riskCounts = { low: 0, medium: 0, high: 0 };
  for (const r of board) riskCounts[r.risk_level] += 1;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_ratio: round4(calibration.globalRatio),
    age_buckets: calibration.ageLaunch,
    watchlist_slugs: snapshot.watchlist,
    rows: board.map(radarRow),
    live,
    risk_counts: riskCounts,
    risk_flag_text: RISK_FLAG_TEXT,
  };
  return { board, radar, calibration };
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

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
