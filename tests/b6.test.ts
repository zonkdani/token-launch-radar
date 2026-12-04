import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot, type SnapshotProtocol } from '../lib/model.ts';

const input = process.env.B6_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const band = baked.conservative_sort;
const live = snapshot.protocols.filter(p => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
const m = radar.model;

// Independent implementation of the fixed (n-1)*p linear-interpolation definition.
function quantile(xs: number[], p: number): number {
  const ordered = xs.toSorted((a, b) => a - b);
  const index = (ordered.length - 1) * p;
  const lower = Math.floor(index);
  return ordered[lower]! + (ordered[Math.ceil(index)]! - ordered[lower]!) * (index - lower);
}
function median(xs: number[]): number { return quantile(xs, 0.5); }
function fold(slug: string): number {
  let hash = 2166136261;
  for (const char of slug) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash % m.folds;
}
function features(p: SnapshotProtocol, train: SnapshotProtocol[]): number[] {
  const logs = train.map(q => Math.log(q.mcap_usd! / q.tvl_usd));
  const category = train.filter(q => (q.category ?? 'Unknown') === (p.category ?? 'Unknown'))
    .map(q => Math.log(q.mcap_usd! / q.tvl_usd));
  const global = median(logs);
  const cat = category.length < m.min_category_n ? global
    : (category.length * median(category) + m.shrinkage_k * global) / (category.length + m.shrinkage_k);
  return [cat, Math.tanh((p.change_7d ?? 0) / m.growth_scale), Math.log(Math.max(1, p.chains.length)), Math.log(p.tvl_usd / 1e8)];
}
function age(p: SnapshotProtocol): number | null {
  return p.listed_at === null ? null : Math.max(0, (Date.parse(snapshot.as_of) - Date.parse(p.listed_at)) / 86400000);
}
const medianAge = median(live.map(age).filter((a): a is number => a !== null));

// Independent weighted standardized ridge solve (Cholesky, not the production
// Gaussian elimination). No production fit, features, calibration or residuals.
function fit(train: SnapshotProtocol[]) {
  const xs = train.map(p => features(p, train));
  const weights = train.map(p => 2 ** (-(age(p) ?? medianAge) / m.age_half_life_days));
  const total = weights.reduce((s, w) => s + w, 0);
  const means = [0, 1, 2, 3].map(j => xs.reduce((s, x, i) => s + weights[i]! * x[j]!, 0) / total);
  const sds = means.map((mu, j) => Math.sqrt(xs.reduce((s, x, i) => s + weights[i]! * (x[j]! - mu) ** 2, 0) / total) || 1);
  const a = Array.from({ length: 5 }, () => Array<number>(5).fill(0));
  const b = Array<number>(5).fill(0);
  train.forEach((p, i) => {
    const x = [1, ...xs[i]!.map((v, j) => (v - means[j]!) / sds[j]!)];
    const y = Math.log(p.mcap_usd! / p.tvl_usd);
    for (let j = 0; j < 5; j++) {
      b[j]! += weights[i]! * x[j]! * y;
      for (let k = 0; k < 5; k++) a[j]![k]! += weights[i]! * x[j]! * x[k]!;
    }
  });
  for (let j = 1; j < 5; j++) a[j]![j]! += m.ridge_lambda;
  const l = Array.from({ length: 5 }, () => Array<number>(5).fill(0));
  for (let i = 0; i < 5; i++) for (let j = 0; j <= i; j++) {
    let v = a[i]![j]!;
    for (let k = 0; k < j; k++) v -= l[i]![k]! * l[j]![k]!;
    l[i]![j] = i === j ? Math.sqrt(v) : v / l[j]![j]!;
  }
  const z = Array<number>(5).fill(0), beta = Array<number>(5).fill(0);
  for (let i = 0; i < 5; i++) {
    let v = b[i]!;
    for (let j = 0; j < i; j++) v -= l[i]![j]! * z[j]!;
    z[i] = v / l[i]![i]!;
  }
  for (let i = 4; i >= 0; i--) {
    let v = z[i]!;
    for (let j = i + 1; j < 5; j++) v -= l[j]![i]! * beta[j]!;
    beta[i] = v / l[i]![i]!;
  }
  const raw = [beta[0]!, ...sds.map((sd, j) => beta[j + 1]! / sd)];
  for (let j = 0; j < 4; j++) raw[0]! -= beta[j + 1]! * means[j]! / sds[j]!;
  raw[2]! *= m.growth_shrink;
  return { raw, means, sds };
}
function predict(p: SnapshotProtocol, train: SnapshotProtocol[], raw: number[]): number {
  const x = features(p, train);
  return raw[0]! + raw[1]! * x[0]! + raw[2]! * x[1]! + raw[3]! * x[2]! + raw[4]! * x[3]!;
}
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);
const residuals = live.map(p => {
  const train = live.filter(q => fold(q.slug) !== fold(p.slug));
  assert.ok(!train.some(q => q.slug === p.slug));
  return Math.log(p.mcap_usd! / p.tvl_usd) - predict(p, train, fit(train).raw);
});

test('B6 bakes only the 128 held-out residuals, fixed quantiles and inclusive OOF coverage', () => {
  assert.equal(live.length, 128);
  assert.equal(m.folds, 5);
  assert.equal(band.n, live.length);
  assert.deepEqual(band.oof_residuals.map((r: { slug: string }) => r.slug), live.map(p => p.slug));
  residuals.forEach((r, i) => close(band.oof_residuals[i].residual, r));
  close(band.q10, quantile(residuals, 0.1));
  close(band.q90, quantile(residuals, 0.9));
  const covered = residuals.filter(r => r >= quantile(residuals, 0.1) && r <= quantile(residuals, 0.9)).length;
  assert.equal(band.covered, covered);
  assert.equal(band.coverage, covered / live.length);
  const full = fit(live);
  const inSample = live.map(p => Math.log(p.mcap_usd! / p.tvl_usd) - predict(p, live, full.raw));
  assert.ok(Math.abs(band.q10 - quantile(inSample, 0.1)) > 0.01);
  assert.ok(Math.abs(band.q90 - quantile(inSample, 0.9)) > 0.01);
  assert.ok(residuals.some((r, i) => Math.abs(r - inSample[i]!) > 0.1));
});

test('B6 independently recomputes every baked LB from snapshot features and the unchanged full fit', () => {
  const full = fit(live);
  for (const row of baked.rows) {
    const p = snapshot.protocols.find(p => p.slug === row.slug)!;
    const x = features(p, live).map((v, j) => Math.round(((v - full.means[j]!) / full.sds[j]!) * 1e12) / 1e12 * full.sds[j]! + full.means[j]!);
    const yhat = full.raw[0]! + full.raw[1]! * x[0]! + full.raw[2]! * x[1]! + full.raw[3]! * x[2]! + full.raw[4]! * x[3]!;
    close(row.lower_bound_log_ratio, yhat + quantile(residuals, 0.1));
    const t = row.log_ratio_terms;
    assert.equal(row.lower_bound_log_ratio, t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term + band.q10);
  }
});

// Load the actual B5 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b5ModelSource = execFileSync('git', ['show', 'b766bdb:lib/model.ts'], { encoding: 'utf8' });
const b5Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b5ModelSource)).toString('base64'));
const b5 = b5Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b5AppSource = execFileSync('git', ['show', 'b766bdb:dashboard/app.js'], { encoding: 'utf8' });

// Small stdlib-only DOM harness executes the entire unmodified app, including
// event handlers and B1-B5 renders. Real-browser checks supplement this harness.
class Element {
  tag: string;
  attrs: Record<string, string> = {};
  children: Element[] = [];
  parent: Element | null = null;
  listeners: Record<string, Function> = {};
  text = '';
  html = '';
  value = '';
  checked = false;
  open = false;
  constructor(tag: string) { this.tag = tag; }
  set className(v: string) { this.attrs.class = v; }
  get className() { return this.attrs.class ?? ''; }
  set textContent(v: string) { this.text = v; this.children.forEach(c => c.parent = null); this.children = []; }
  get textContent(): string { return this.text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(v: string) { this.html = v; }
  setAttribute(k: string, v: unknown) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); if (k === 'checked') this.checked = true; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  appendChild(c: Element) { if (c.parent) c.parent.children = c.parent.children.filter(x => x !== c); c.parent = this; this.children.push(c); return c; }
  addEventListener(k: string, fn: Function) { this.listeners[k] = fn; }
  get isConnected(): boolean { return this.parent !== null; }
  showModal() { this.open = true; }
  close() { this.open = false; this.listeners.close?.(); }
  click() { this.listeners.click?.({ stopPropagation() {} }); }
  all(predicate: (e: Element) => boolean): Element[] { return [...(predicate(this) ? [this] : []), ...this.children.flatMap(c => c.all(predicate))]; }
  serialize(): string { return JSON.stringify([this.tag, this.attrs, this.text, this.html, this.children.map(c => c.serialize())]); }
}
function dashboard(source: string, data: string) {
  const root = new Element('body');
  for (const id of ['board', 'rerun', 'top50', 'repro-status', 'hash-snap', 'hash-feat', 'hash-coef', 'hash-rank']) {
    const e = new Element('div'); e.setAttribute('id', id); root.appendChild(e);
  }
  const byId = (id: string) => root.all(e => e.attrs.id === id)[0]!;
  const blobs: Blob[] = [];
  const context = vm.createContext({
    TextEncoder, URLSearchParams, Blob,
    URL: { createObjectURL(blob: Blob) { blobs.push(blob); return 'blob:local'; }, revokeObjectURL() {} },
    document: { createElement: (tag: string) => new Element(tag), createTextNode(text: string) { const e = new Element('#text'); e.textContent = text; return e; }, getElementById: byId },
    window: { location: { hash: '', pathname: '/dashboard/index.html', search: '' }, history: { replaceState() {} }, addEventListener() {} },
  });
  vm.runInContext(data, context);
  vm.runInContext(source, context);
  const table = () => root.all(e => e.tag === 'table')[0]!;
  return { root, byId, table, blobs, context };
}

test('B6 OFF preserves B5 board bytes, all old data, and rendered table bytes; ON is only a re-sort', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b5.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.conservative_sort;
  // B7 (a later layer) adds what_if and per-row features: strip those too, so this
  // comparison still pins B6's own data against B5's.
  delete oldData.what_if;
  // B9 adds coverage and per-row reason codes: strip those too.
  delete oldData.coverage;
  // B10 adds the calibration explorer: strip it too.
  delete oldData.calibration_explorer;
  // B12–B16 (Radar-8, later layers) add the tour, the red-team map, the
  // provenance card and the slot picker: strip those too.
  delete oldData.red_team;
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  oldData.set_aside.forEach((r: { reason_code?: unknown }) => delete r.reason_code);
  oldData.rows.forEach((r: { lower_bound_log_ratio?: number; features?: unknown; rank_quantiles?: unknown }) => { delete r.lower_bound_log_ratio; delete r.features; delete r.rank_quantiles; });
  assert.equal(JSON.stringify(oldData), JSON.stringify(b5.radar));
  const oldPage = dashboard(b5AppSource, b5Model.dataScript(b5.radar));
  const page = dashboard(appSource, dataScript(radar));
  const before = page.table().serialize();
  assert.equal(page.byId('conservative-sort').attrs['aria-pressed'], 'false');
  assert.equal(before, oldPage.table().serialize());
  const dataBefore = JSON.stringify(page.context.window.RADAR);
  // Poison model replay after initial B4 verification: toggling must not fit.
  page.context.window.RADAR_REPLAY.stages = () => { throw new Error('Unexpected refit'); };
  page.byId('conservative-sort').click();
  assert.equal(page.byId('conservative-sort').attrs['aria-pressed'], 'true');
  const expected = baked.rows.toSorted((a: any, b: any) => b.lower_bound_log_ratio - a.lower_bound_log_ratio || a.rank - b.rank);
  const ranks = page.table().all(e => e.tag === 'tbody')[0]!.children.map(tr => Number(tr.children[1]!.textContent));
  assert.deepEqual(ranks, expected.map((r: any) => r.rank));
  assert.notEqual(page.table().serialize(), before);
  assert.equal(JSON.stringify(page.context.window.RADAR), dataBefore);
  page.byId('conservative-sort').click();
  assert.equal(page.table().serialize(), before);
  // Filter composition preserves the conservative order and returns to B5 OFF.
  page.byId('q').value = 'bridge'; page.byId('q').listeners.input!();
  const filtered = page.table().serialize();
  page.byId('conservative-sort').click();
  page.byId('conservative-sort').click();
  assert.equal(page.table().serialize(), filtered);
});

test('B1-B5 still render and B4 Re-run/top-50 stay independent of B6', async () => {
  const page = dashboard(appSource, dataScript(radar));
  assert.match(page.root.textContent, /Honesty scoreboard/);
  assert.match(page.root.textContent, /Baseline lift · held-out \(OOF\)/);
  assert.match(page.byId('oof-band').textContent, /Empirical OOF coverage: 79\.6875% \(102\/128\)/);
  assert.ok(page.root.all(e => e.html.includes('<circle')).length > 0);
  for (const key of ['snap', 'feat', 'coef', 'rank']) assert.equal(page.byId('hash-' + key).className, 'hash-cell match');
  const download = await page.blobs.at(-1)!.text();
  assert.equal(JSON.parse(download).length, 50);
  page.byId('conservative-sort').click();
  page.byId('rerun').click();
  assert.equal(await page.blobs.at(-1)!.text(), download);
  assert.equal(page.byId('repro-status').textContent, 'All four stages verified locally');
  const checks = page.table().all(e => e.attrs.class === 'cmp-check');
  checks[0]!.checked = true; checks[0]!.listeners.change!();
  const second = page.table().all(e => e.attrs.class === 'cmp-check')[1]!;
  second.checked = true; second.listeners.change!();
  assert.match(page.root.textContent, /Score gap by term/);
  const firstRow = page.table().all(e => e.tag === 'tbody')[0]!.children[0]!;
  firstRow.click();
  assert.match(page.byId('detail').textContent, /Why this rank/);
  assert.ok(page.byId('detail').all(e => e.className === 'attr-row').length >= 5);
  assert.match(page.byId('detail').textContent, /the same number board.json carries/);
});
