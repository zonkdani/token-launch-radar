import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';
import { dashboard } from './harness.ts';

const input = process.env.B15_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');

const bySlug = new Map(baked.rows.map((r: any) => [r.slug, r]));
const predOf = (r: any) => {
  const t = r.log_ratio_terms;
  return t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
};
const widthOf = (r: any) => r.rank_quantiles[8] - r.rank_quantiles[0];
// Independent top-k by adjusted score (predicted − lambda·width), slug ascending on ties.
const topK = (k: number, lambda: number) =>
  [...baked.rows]
    .sort((a: any, b: any) => (predOf(b) - lambda * widthOf(b)) - (predOf(a) - lambda * widthOf(a)) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, k)
    .map((r: any) => r.slug);

test('B15 slot picker: full grid, valid picks, totals recompute, no swap ever fires', () => {
  const sp = baked.slot_picker;
  assert.deepEqual(sp.lambdas, [0, 0.0025, 0.005, 0.01, 0.02]);
  assert.deepEqual(sp.ks, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(sp.picks.length, 50);
  for (const p of sp.picks) {
    assert.equal(p.slugs.length, p.k, 'k=' + p.k + ' lambda=' + p.lambda);
    assert.equal(new Set(p.slugs).size, p.k, 'duplicate slug in pick');
    for (const slug of p.slugs) assert.ok(bySlug.has(slug), slug);
    const totalPred = Math.round(p.slugs.reduce((s: number, slug: string) => s + predOf(bySlug.get(slug)), 0) * 1e4) / 1e4;
    const totalRisk = p.slugs.reduce((s: number, slug: string) => s + widthOf(bySlug.get(slug)), 0);
    assert.equal(p.total_predicted, totalPred, 'k=' + p.k + ' lambda=' + p.lambda);
    assert.equal(p.total_risk, totalRisk, 'k=' + p.k + ' lambda=' + p.lambda);
    assert.equal(p.swaps, 0, 'local swap fired at k=' + p.k + ' lambda=' + p.lambda);
  }
});

test('B15 every grid pick is the independent top-k by adjusted score', () => {
  for (const p of baked.slot_picker.picks) {
    assert.deepEqual(p.slugs, topK(p.k, p.lambda), 'k=' + p.k + ' lambda=' + p.lambda);
  }
});

test('B15 the lambda slider actually moves the picks', () => {
  const sets = (k: number) => new Set(baked.slot_picker.picks.filter((p: any) => p.k === k).map((p: any) => p.slugs.join(',')));
  assert.ok(sets(10).size >= 3, 'k=10 sets: ' + sets(10).size);
  assert.ok(sets(5).size >= 2, 'k=5 sets: ' + sets(5).size);
  // At lambda 0 the picker ranks by predicted log ratio, not implied value:
  // its #1 is not the board's #1.
  const k5l0 = baked.slot_picker.picks.find((p: any) => p.k === 5 && p.lambda === 0)!;
  assert.notEqual(k5l0.slugs[0], baked.rows[0].slug);
  assert.equal(k5l0.slugs[0], 'sophon-bridge');
});

test('B15 slot picker panel renders, and the k/lambda controls change the picks', () => {
  const page = dashboard(appSource, dataScript(radar));
  const panel = page.byId('slot-picker-panel');
  assert.ok(panel, 'no #slot-picker-panel');
  assert.match(page.root.textContent, /Slot picker: pick 5 of 226 by predicted log ratio/);
  assert.match(page.root.textContent, /no cross-row covariance/);
  assert.match(page.root.textContent, /treat the picks as a screen, not a portfolio/);
  let items = panel.all(e => e.tag === 'ol')[0]!.children;
  assert.equal(items.length, 5);
  assert.ok(items[0]!.textContent.includes('sophon-bridge') || items[0]!.textContent.includes('Sophon'), items[0]!.textContent);
  // Frontier table: one row per lambda for the current k, current lambda highlighted.
  const frows = panel.all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(frows.length, 5);
  assert.ok(frows[0]!.className.includes('frontier-now'), 'current lambda row not highlighted');
  const dots = panel.all(e => e.tag === 'circle');
  assert.equal(dots.length, 5);
  assert.equal(dots.filter((d: any) => d.attrs.class === 'frontier-now-dot').length, 1);
  // Move lambda to 0.01 at k=5: monarq enters, fluxion-network leaves.
  const lSelect = page.byId('slot-lambda');
  lSelect.value = '0.01';
  lSelect.listeners.change!();
  const panel2 = page.byId('slot-picker-panel');
  items = panel2.all(e => e.tag === 'ol')[0]!.children;
  assert.equal(items.length, 5);
  const text = items.map((li: any) => li.textContent).join(' ');
  assert.ok(text.includes('Monarq'), text);
  assert.ok(!text.includes('Fluxion'), text);
  // Move k to 10: ten picked cards.
  const kSelect = page.byId('slot-k');
  kSelect.value = '10';
  kSelect.listeners.change!();
  const panel3 = page.byId('slot-picker-panel');
  assert.equal(panel3.all(e => e.tag === 'ol')[0]!.children.length, 10);
  assert.match(page.root.textContent, /Slot picker: pick 10 of 226/);
  // The tour changelog grew: slide 1 now lists B15 too.
  assert.match(baked.tour.steps[0].body, /B15/);
});

// B15 adds the slot picker plus one changelog line, so the baked data must
// equal the B16 build plus exactly those two changes; the board table is unchanged.
const b16ModelSource = execFileSync('git', ['show', '53e3e52:lib/model.ts'], { encoding: 'utf8' });
const b16Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b16ModelSource)).toString('base64'));
const b16 = b16Model.buildRadar(snapshot);
const b16AppSource = execFileSync('git', ['show', '53e3e52:dashboard/app.js'], { encoding: 'utf8' });

test('B15 board.json is byte-identical to B16 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b16.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.slot_picker;
  oldData.tour = b16.radar.tour; // the changelog gained its B15 line; the only other generator change
  assert.equal(JSON.stringify(oldData), JSON.stringify(b16.radar));
  const oldPage = dashboard(b16AppSource, b16Model.dataScript(b16.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});
