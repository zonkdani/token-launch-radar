import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';
import { dashboard } from './harness.ts';

const input = process.env.B16_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar, fit } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');

// Spearman, written independently from the generator's and the page's:
// Pearson correlation of the average-rank vectors.
function spearman(a: number[], b: number[]): number {
  const ranks = (xs: number[]): number[] => {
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
  const ra = ranks(a);
  const rb = ranks(b);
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
  return num / Math.sqrt(da * db);
}

test('B16 provenance: counts, feature dictionary, histograms, missingness', () => {
  const prov = baked.provenance;
  assert.deepEqual(prov.counts, { total: 758, board: 226, live: 416, set_aside: 116, mcap_missing: 614 });
  assert.equal(prov.features.length, 4);
  assert.deepEqual(prov.features.map((f: any) => f.key), ['category', 'growth', 'chains', 'size']);
  for (const f of prov.features) {
    assert.ok(f.label.length > 0 && f.definition.length > 20, f.key);
    assert.deepEqual(f.quantiles, baked.what_if.quantiles[f.key]);
    assert.equal(f.histogram.length, 10);
    assert.equal(f.histogram.reduce((s: number, n: number) => s + n, 0), 226, f.key);
    assert.ok(f.histogram.every((n: number) => Number.isInteger(n) && n >= 0), f.key);
  }
  const growth = prov.features.find((f: any) => f.key === 'growth')!;
  assert.equal(growth.missing, 4);
  const wantMissing = snapshot.protocols.filter((p) => p.change_7d === null || p.change_7d === undefined).map((p) => p.name).sort();
  assert.equal(wantMissing.length, 4);
  assert.deepEqual(growth.missing_names.sort(), wantMissing);
  for (const f of prov.features.filter((x: any) => x.key !== 'growth')) {
    assert.equal(f.missing, 0, f.key);
    assert.deepEqual(f.missing_names, []);
  }
  assert.equal(prov.oof_pairs.length, 128);
  assert.equal(prov.stored_spearman, 0.3049);
});

test('B16 embedded OOF pairs reproduce the stored Spearman, and are the build pairs', () => {
  const pairs = baked.provenance.oof_pairs as [number, number][];
  const rho = spearman(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
  assert.equal(Math.round(rho * 1e4) / 1e4, baked.provenance.stored_spearman);
  assert.equal(Math.round(rho * 1e4) / 1e4, 0.3049);
  // The embedded pairs are exactly the fit's out-of-fold points, not a copy.
  assert.deepEqual(pairs, (fit as any).oofPoints.map((p: any) => [p.predicted, p.actual]));
});

test('B16 provenance panel renders the dictionary, the recomputation and the anchor', () => {
  const page = dashboard(appSource, dataScript(radar));
  const panel = page.byId('provenance-panel');
  assert.ok(panel, 'no #provenance-panel');
  assert.match(page.root.textContent, /Provenance & metric card/);
  assert.match(page.root.textContent, /758 protocols/);
  assert.match(page.root.textContent, /226 on the board, 416 live, 116 set aside/);
  assert.match(page.root.textContent, /614 of 758 record no market cap/);
  const rows = panel.all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(rows.length, 4);
  baked.provenance.features.forEach((f: any, i: number) => {
    const text = rows[i]!.textContent;
    assert.ok(text.includes(f.label), f.label);
    assert.ok(text.includes(f.definition.slice(0, 40)), f.key);
    assert.ok(text.includes('p10 ' + f.quantiles.p10.toFixed(2)), f.key);
    const bars = rows[i]!.all(e => e.tag === 'i');
    assert.equal(bars.length, 10, f.key);
    const max = Math.max(...f.histogram, 1);
    bars.forEach((bar, j) => {
      const want = Math.max(f.histogram[j] === 0 ? 0 : 2, Math.round((f.histogram[j] / max) * 100));
      assert.ok(bar.attrs.style!.includes('height:' + want + '%'), f.key + ' bin ' + j + ': ' + bar.attrs.style);
    });
  });
  const growthText = rows[1]!.textContent;
  assert.ok(growthText.includes('4 (0.5%)'), growthText);
  for (const name of baked.provenance.features[1].missing_names) assert.ok(growthText.includes(name), name);
  // The page's own recomputation lands on the stored value, and the B4
  // anchor is surfaced as verified.
  assert.match(page.root.textContent, /Result: 0\.3049 — stored 0\.3049 — matches the stored value/);
  assert.match(page.root.textContent, new RegExp('rank anchor ' + baked.hashes.rank));
  assert.match(page.root.textContent, /verified locally at load/);
  // The tour changelog grew: slide 1 now lists B16 too.
  assert.match(baked.tour.steps[0].body, /B16/);
});

// B16 adds provenance plus one changelog line, so the baked data must equal
// the B12 build plus exactly those two changes; the board table is unchanged.
const b12ModelSource = execFileSync('git', ['show', '44f07df:lib/model.ts'], { encoding: 'utf8' });
const b12Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b12ModelSource)).toString('base64'));
const b12 = b12Model.buildRadar(snapshot);
const b12AppSource = execFileSync('git', ['show', '44f07df:dashboard/app.js'], { encoding: 'utf8' });

test('B16 board.json is byte-identical to B12 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b12.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.provenance;
  // B15 (a later Radar-8 layer) adds the slot picker: strip it too.
  delete oldData.slot_picker;
  oldData.tour = b12.radar.tour; // the changelog gained its B16 line; the only other generator change
  assert.equal(JSON.stringify(oldData), JSON.stringify(b12.radar));
  const oldPage = dashboard(b12AppSource, b12Model.dataScript(b12.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});
