import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot, type SnapshotProtocol } from '../lib/model.ts';

const input = process.env.B10_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const cal = baked.calibration_explorer;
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
const close = (actual: number, expected: number, tol = 1e-3) => assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);
// Independent OOF predictions: each live protocol predicted by the fit on the other folds.
const oof = live.map(p => {
  const train = live.filter(q => fold(q.slug) !== fold(p.slug));
  return { predicted: predict(p, train, fit(train).raw), actual: Math.log(p.mcap_usd! / p.tvl_usd) };
});

test('B10 decile bins partition the 128 OOF points with honest 95% intervals', () => {
  assert.equal(cal.n, 128);
  assert.equal(cal.bins.length, 10);
  assert.deepEqual(cal.bins.map((b: any) => b.n), [13, 13, 13, 13, 13, 13, 13, 13, 12, 12]);
  const sorted = [...oof].sort((a, b) => a.predicted - b.predicted || a.actual - b.actual);
  const sizes = [13, 13, 13, 13, 13, 13, 13, 13, 12, 12];
  let at = 0;
  sizes.forEach((size, i) => {
    const slice = sorted.slice(at, at + size);
    at += size;
    const b = cal.bins[i];
    const preds = slice.map(p => p.predicted);
    const actuals = slice.map(p => p.actual);
    const meanPred = preds.reduce((s, v) => s + v, 0) / size;
    const meanActual = actuals.reduce((s, v) => s + v, 0) / size;
    const sd = Math.sqrt(actuals.reduce((s, v) => s + (v - meanActual) * (v - meanActual), 0) / (size - 1));
    const se = sd / Math.sqrt(size);
    close(b.lo, Math.min(...preds));
    close(b.hi, Math.max(...preds));
    close(b.mean_predicted, meanPred);
    close(b.mean_actual, meanActual);
    close(b.sd_actual, sd);
    close(b.ci_lo, meanActual - 1.96 * se);
    close(b.ci_hi, meanActual + 1.96 * se);
    assert.ok(b.ci_lo <= b.mean_actual && b.mean_actual <= b.ci_hi);
    assert.ok(b.ci_hi - b.ci_lo > 0.5, 'bin ' + i + ' interval is suspiciously narrow: ' + (b.ci_hi - b.ci_lo));
    if (i > 0) assert.ok(b.lo >= cal.bins[i - 1].lo);
  });
});

// Load the actual B9 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b9ModelSource = execFileSync('git', ['show', '78ad58f:lib/model.ts'], { encoding: 'utf8' });
const b9Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b9ModelSource)).toString('base64'));
const b9 = b9Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b9AppSource = execFileSync('git', ['show', '78ad58f:dashboard/app.js'], { encoding: 'utf8' });

// Small stdlib-only DOM harness executes the entire unmodified app, including
// event handlers and B1-B9 renders. Real-browser checks supplement this harness.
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
const logRatioOf = (r: any) => {
  const t = r.log_ratio_terms;
  return t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
};

test('B10 board.json is byte-identical to B9 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b9.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.calibration_explorer;
  // B12–B16 (Radar-8, later layers) add the tour, the red-team map, the
  // provenance card and the slot picker: strip those too.
  delete oldData.red_team;
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  // B8 (a later layer) adds per-row rank quantiles: strip those too.
  oldData.rows.forEach((r: { rank_quantiles?: unknown }) => delete r.rank_quantiles);
  assert.equal(JSON.stringify(oldData), JSON.stringify(b9.radar));
  const oldPage = dashboard(b9AppSource, b9Model.dataScript(b9.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});

test('B10 clicking a bin filters the board to that predicted range, and Clear restores it', () => {
  const page = dashboard(appSource, dataScript(radar));
  assert.match(page.root.textContent, /Calibration explorer/);
  const svgEl = page.root.all(e => e.html.includes('Calibration curve'))[0]!;
  assert.equal((svgEl.html.match(/<circle/g) || []).length, 10);
  const calTable = page.root.all(e => e.tag === 'table').find(t => t.textContent.includes('95% CI on mean actual'))!;
  const binRows = calTable.all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(binRows.length, 10);
  const bin = cal.bins[5];
  const expected = baked.rows.filter((r: any) => { const lr = logRatioOf(r); return lr >= bin.lo && lr <= bin.hi; });
  assert.ok(expected.length > 0 && expected.length < 226);
  binRows[5]!.click();
  const shown = page.table().all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(shown.length, expected.length);
  assert.match(page.table().textContent, /Calibration filter: bin 6/);
  const shownRanks = shown.map(tr => Number(tr.children[1]!.textContent));
  assert.deepEqual(shownRanks, expected.map((r: any) => r.rank));
  page.byId('calibration-clear').click();
  assert.equal(page.table().all(e => e.tag === 'tbody')[0]!.children.length, 226);
});
