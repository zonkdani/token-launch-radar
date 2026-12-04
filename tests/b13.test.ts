import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';
import { dashboard } from './harness.ts';

const input = process.env.B13_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));

const logRatioOf = (r: any) => {
  const t = r.log_ratio_terms;
  return t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
};
const impliedAt = (r: any, logRatio: number) => {
  const ratio = Math.min(2.0, Math.max(0.005, Math.exp(logRatio)));
  return Math.max(1, Math.round(r.tvl_usd * ratio * r.age_multiplier));
};
const topSlugs = (scored: { slug: string; implied: number }[], n: number) =>
  [...scored].sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)).slice(0, n).map((r) => r.slug);
// Kendall tau, written independently from the generator's: concordant minus
// discordant over the pairs of the intersection, in each order.
function kendallTau(a: string[], b: string[]): number {
  const inB = new Set(b);
  const aa = a.filter((s) => inB.has(s));
  const inA = new Set(a);
  const bb = b.filter((s) => inA.has(s));
  const pos = new Map(bb.map((s, i) => [s, i]));
  let c = 0;
  let d = 0;
  for (let i = 0; i < aa.length; i++) {
    for (let j = i + 1; j < aa.length; j++) {
      if (pos.get(aa[i]!)! < pos.get(aa[j]!)!) c++;
      else d++;
    }
  }
  return c + d === 0 ? 1 : Math.round(((c - d) / (c + d)) * 1e4) / 1e4;
}

test('B13 red-team map: seven attacks, taus in range, stability leads with the worst', () => {
  const rt = baked.red_team;
  assert.equal(rt.top_n, 10);
  assert.equal(rt.attacks.length, 7);
  const names = rt.attacks.map((a: any) => a.name);
  assert.deepEqual(names, ['lofo-category', 'lofo-growth', 'lofo-chain', 'lofo-size', 'drop-outlier', 'flip-largest', 'tiebreak-desc']);
  for (const a of rt.attacks) {
    assert.ok(a.tau >= -1 && a.tau <= 1, a.name + ' tau ' + a.tau);
    assert.ok(Array.isArray(a.movers) && a.movers.length <= 3, a.name);
    for (const m of a.movers) {
      assert.ok(typeof m.slug === 'string' && typeof m.name === 'string');
      // from_rank 11 means the row entered the top 10 from outside it;
      // to_rank null means it left the top 10.
      assert.ok(Number.isInteger(m.from_rank) && m.from_rank >= 1 && m.from_rank <= 11);
      assert.ok(m.to_rank === null || (Number.isInteger(m.to_rank) && m.to_rank >= 1 && m.to_rank <= 10));
    }
  }
  const taus = rt.attacks.map((a: any) => a.tau);
  assert.equal(rt.stability.min_tau, Math.min(...taus));
  assert.equal(rt.stability.mean_tau, Math.round((taus.reduce((s: number, v: number) => s + v, 0) / taus.length) * 1e4) / 1e4);
});

test('B13 base re-rank from the terms reproduces the board exactly', () => {
  // The attacks recompute implied values from the row's own terms; the base
  // case must land on the board's implied values and order, or every tau is
  // measured against a ranking the board does not carry.
  baked.rows.forEach((r: any) => {
    assert.equal(impliedAt(r, logRatioOf(r)), r.implied_value_usd, r.slug);
  });
  const baseTop = topSlugs(baked.rows.map((r: any) => ({ slug: r.slug, implied: r.implied_value_usd })), 10);
  assert.deepEqual(baseTop, baked.rows.slice(0, 10).map((r: any) => r.slug));
});

test('B13 lofo-size, flip-largest and drop-outlier taus are independently reproduced', () => {
  const baseTop = topSlugs(baked.rows.map((r: any) => ({ slug: r.slug, implied: r.implied_value_usd })), 10);
  const byName = new Map(baked.red_team.attacks.map((a: any) => [a.name, a]));
  // Leave-one-feature-out on the size term.
  const lofoSize = topSlugs(baked.rows.map((r: any) => ({
    slug: r.slug, implied: impliedAt(r, logRatioOf(r) - r.log_ratio_terms.size_term),
  })), 10);
  assert.equal(byName.get('lofo-size').tau, kendallTau(baseTop, lofoSize));
  // Flip-largest: each top-10 row's biggest feature term reverses sign.
  const terms = ['category_term', 'growth_term', 'chain_term', 'size_term'];
  const flipped = topSlugs(baked.rows.map((r: any) => {
    if (!baseTop.includes(r.slug)) return { slug: r.slug, implied: r.implied_value_usd };
    let biggest = terms[0]!;
    for (const k of terms) if (Math.abs(r.log_ratio_terms[k]) > Math.abs(r.log_ratio_terms[biggest])) biggest = k;
    return { slug: r.slug, implied: impliedAt(r, logRatioOf(r) - 2 * r.log_ratio_terms[biggest]) };
  }), 10);
  assert.equal(byName.get('flip-largest').tau, kendallTau(baseTop, flipped));
  // Drop-outlier removes the top-10 row with the largest single feature term.
  let argmax = '';
  let argmaxTerm = -1;
  for (const slug of baseTop) {
    const r = baked.rows.find((x: any) => x.slug === slug)!;
    for (const k of terms) {
      if (Math.abs(r.log_ratio_terms[k]) > argmaxTerm) { argmaxTerm = Math.abs(r.log_ratio_terms[k]); argmax = slug; }
    }
  }
  const dropped = byName.get('drop-outlier');
  assert.ok(dropped.label.includes(baked.rows.find((x: any) => x.slug === argmax)!.name), dropped.label);
  const kept = topSlugs(baked.rows.filter((r: any) => r.slug !== argmax).map((r: any) => ({ slug: r.slug, implied: r.implied_value_usd })), 10);
  assert.equal(dropped.tau, kendallTau(baseTop, kept));
  // The dropped row is a mover that left the top 10.
  assert.ok(dropped.movers.some((m: any) => m.slug === argmax && m.to_rank === null));
});

// Load the actual B11 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b11ModelSource = execFileSync('git', ['show', 'febbc49:lib/model.ts'], { encoding: 'utf8' });
const b11Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b11ModelSource)).toString('base64'));
const b11 = b11Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b11AppSource = execFileSync('git', ['show', 'febbc49:dashboard/app.js'], { encoding: 'utf8' });

test('B13 board.json is byte-identical to B11 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b11.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.red_team;
  // B12, B16, B15 (later Radar-8 layers) add the tour, the provenance card
  // and the slot picker: strip those too, so this still pins B13's own data.
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  assert.equal(JSON.stringify(oldData), JSON.stringify(b11.radar));
  const oldPage = dashboard(b11AppSource, b11Model.dataScript(b11.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});

test('B13 red-team panel renders the stability score and all seven attacks', () => {
  const page = dashboard(appSource, dataScript(radar));
  const panel = page.byId('red-team-panel');
  assert.ok(panel, 'no #red-team-panel');
  assert.match(page.root.textContent, /Red-team fragility map/);
  assert.match(page.root.textContent, /Stability: worst Kendall tau/);
  assert.match(page.root.textContent, new RegExp('mean ' + baked.red_team.stability.mean_tau.toFixed(2)));
  const rows = panel.all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(rows.length, 7);
  baked.red_team.attacks.forEach((a: any, i: number) => {
    const text = rows[i]!.textContent;
    assert.ok(text.includes(a.label), a.label);
    assert.ok(text.includes(a.tau.toFixed(2)), a.tau);
  });
  // The tie-break attack names the slug order, and at least one attack moves a row.
  assert.match(page.root.textContent, /Reverse the slug tie-break/);
  assert.ok(baked.red_team.attacks.some((a: any) => a.movers.length > 0), 'no attack moves any row');
});
