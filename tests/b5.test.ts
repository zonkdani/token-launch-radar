import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calibrate, categoryLog, fitRidge, MODEL, parseSnapshot } from '../lib/model.ts';
import { buildRadar } from '../lib/model.ts';

const input = process.env.B5_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { radar } = buildRadar(snapshot);

function fold(slug: string, folds: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h % folds;
}
function rank(xs: number[]): number[] {
  const sorted = xs.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1]!.v === sorted[i]!.v) j++;
    for (let k = i; k <= j; k++) out[sorted[k]!.i] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}
function spearman(a: number[], b: number[]): number {
  const x = rank(a), y = rank(b), mx = x.reduce((s, v) => s + v, 0) / x.length, my = y.reduce((s, v) => s + v, 0) / y.length;
  let n = 0, dx = 0, dy = 0;
  for (let i = 0; i < x.length; i++) { n += (x[i]! - mx) * (y[i]! - my); dx += (x[i]! - mx) ** 2; dy += (y[i]! - my) ** 2; }
  return dx === 0 || dy === 0 ? 0 : n / Math.sqrt(dx * dy);
}
const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

test('B5 strip independently recomputes OOF baselines and uses validation eval mask', () => {
  const live = calibrate(snapshot).live;
  const actual = live.map(p => Math.log(p.mcap_usd! / p.tvl_usd));
  const age = live.map(p => p.listed_at ? Math.max(0, (Date.parse(snapshot.as_of) - Date.parse(p.listed_at)) / 86400000) : null).filter((x): x is number => x !== null).sort((a,b)=>a-b);
  const medianAge = age.length % 2 ? age[Math.floor(age.length/2)]! : (age[age.length/2-1]! + age[age.length/2]!)/2;
  const modelPred = new Array<number>(live.length), categoryPred = new Array<number>(live.length);
  for (let i = 0; i < live.length; i++) {
    const f = fold(live[i]!.slug, MODEL.folds);
    const train = live.filter(p => fold(p.slug, MODEL.folds) !== f);
    const beta = fitRidge(train, MODEL, snapshot.as_of, medianAge);
    // Independently construct model features to avoid reusing the strip implementation.
    const cat = categoryLog(live[i]!.category, train, MODEL);
    const growth = Math.tanh((live[i]!.change_7d ?? 0) / MODEL.growth_scale);
    const chains = Math.log(Math.max(1, live[i]!.chains.length));
    const tvl = Math.log(live[i]!.tvl_usd / 1e8);
    modelPred[i] = beta[0]! + beta[1]! * cat + beta[2]! * growth + beta[3]! * chains + beta[4]! * tvl;
    categoryPred[i] = cat;
  }
  assert.equal(live.length, radar.validation.n_live);
  assert.deepEqual(live.map(p => p.slug), radar.snapshot.protocols.filter(p => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0).map(p => p.slug));
  const independent = { model: round4(spearman(modelPred, actual)), tvl: round4(spearman(live.map(p => p.tvl_usd), actual)), category_median: round4(spearman(categoryPred, actual)) };
  assert.deepEqual(radar.baseline_lift.held_out_spearman, independent);
  assert.equal(radar.baseline_lift.held_out_spearman.model, radar.validation.spearman);
  assert.equal(radar.baseline_lift.held_out_spearman.category_median, radar.validation.baseline_spearman);
  const top = (values: number[], n: number) => new Set(live.map((p, i) => ({ slug: p.slug, value: values[i]! })).sort((a,b)=>b.value-a.value || a.slug.localeCompare(b.slug)).slice(0,n).map(x=>x.slug));
  for (const n of [10,25,50]) {
    const mt = top(modelPred,n);
    for (const [name, values] of [['tvl',live.map(p=>p.tvl_usd)],['category_median',categoryPred]] as const) {
      const other = top(values,n);
      const intersection = [...mt].filter(slug=>other.has(slug)).length;
      assert.equal(radar.baseline_lift.jaccard[String(n)]![name], round4(intersection/(mt.size+other.size-intersection)));
    }
  }
  assert.deepEqual(Object.keys(radar.baseline_lift.jaccard).sort(), ['10','25','50']);
  assert.equal(radar.validation.n_live, 128);
});
