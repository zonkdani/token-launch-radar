import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot, type SnapshotProtocol } from '../lib/model.ts';

const input = process.env.B7_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const live = snapshot.protocols.filter(p => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
const m = radar.model;
const w = baked.what_if;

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
const close = (actual: number, expected: number, tol = 1e-9) => assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);
const full = fit(live);
const grid = (v: number, j: number) => Math.round(((v - full.means[j]!) / full.sds[j]!) * 1e12) / 1e12 * full.sds[j]! + full.means[j]!;

test('B7 bakes the grid-rounded features and full-precision coefficients the row was scored on', () => {
  assert.equal(baked.rows.length, 226);
  assert.equal(w.coefficients.length, 5);
  w.coefficients.forEach((c: number, i: number) => close(c, full.raw[i]!));
  full.means.forEach((mu: number, j: number) => close(w.mu[j], mu));
  full.sds.forEach((sd: number, j: number) => close(w.sd[j], sd));
  for (const row of baked.rows) {
    const p = snapshot.protocols.find(p => p.slug === row.slug)!;
    const x = features(p, live);
    const keys = ['category', 'growth', 'chains', 'size'];
    keys.forEach((key, j) => close(row.features[key], grid(x[j]!, j)));
    // Coefficient x feature is exactly the row's own term, and the terms,
    // exponentiated through the ratio clamp, reproduce the fitted ratio.
    const t = row.log_ratio_terms;
    const terms = [t.intercept, t.category_term, t.growth_term, t.chain_term, t.size_term];
    close(w.coefficients[1] * row.features.category, t.category_term);
    close(w.coefficients[2] * row.features.growth, t.growth_term);
    close(w.coefficients[3] * row.features.chains, t.chain_term);
    close(w.coefficients[4] * row.features.size, t.size_term);
    const sum = terms.reduce((s: number, v: number) => s + v, 0);
    close(Math.min(2.0, Math.max(0.005, Math.exp(sum))), row.fitted_ratio);
  }
});

test('B7 quantiles are the board rows\u2019 own p10/median/p90 per feature', () => {
  const keys = ['category', 'growth', 'chains', 'size'];
  for (const key of keys) {
    const values = baked.rows.map((r: any) => r.features[key]);
    close(w.quantiles[key].p10, quantile(values, 0.1), 1e-12);
    close(w.quantiles[key].p50, quantile(values, 0.5), 1e-12);
    close(w.quantiles[key].p90, quantile(values, 0.9), 1e-12);
    assert.ok(w.quantiles[key].p10 <= w.quantiles[key].p50 && w.quantiles[key].p50 <= w.quantiles[key].p90);
  }
});

// Load the actual B6 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b6ModelSource = execFileSync('git', ['show', 'f3a59a9:lib/model.ts'], { encoding: 'utf8' });
const b6Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b6ModelSource)).toString('base64'));
const b6 = b6Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b6AppSource = execFileSync('git', ['show', 'f3a59a9:dashboard/app.js'], { encoding: 'utf8' });

// Small stdlib-only DOM harness executes the entire unmodified app, including
// event handlers and B1-B6 renders. Real-browser checks supplement this harness.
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
function fmtUsd(n: number): string {
  if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  return '$' + Math.round(n);
}

test('B7 board.json is byte-identical to B6 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b6.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.what_if;
  // B9 (a later layer) adds coverage and per-row reason codes: strip those too.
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
  oldData.rows.forEach((r: { features?: unknown; rank_quantiles?: unknown }) => { delete r.features; delete r.rank_quantiles; });
  assert.equal(JSON.stringify(oldData), JSON.stringify(b6.radar));
  const oldPage = dashboard(b6AppSource, b6Model.dataScript(b6.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});

test('B7 sliders start on the row, move the implied value exactly, and reset', () => {
  const page = dashboard(appSource, dataScript(radar));
  const firstRow = page.table().all(e => e.tag === 'tbody')[0]!.children[0]!;
  firstRow.click();
  const detail = page.byId('detail');
  assert.match(detail.textContent, /What if/);
  const sliders = detail.all(e => e.attrs.class === 'whatif-slider');
  assert.equal(sliders.length, 4);
  const row = baked.rows[0];
  const keys = ['category', 'growth', 'chains', 'size'];
  sliders.forEach((s, j) => {
    const z0 = (row.features[keys[j]!] - w.mu[j]) / w.sd[j];
    assert.ok(Math.abs(parseFloat(s.value) - z0) < 1e-9, `${keys[j]} slider ${s.value} != ${z0}`);
  });
  const readout = page.byId('whatif-readout');
  assert.match(readout.textContent, /At these settings: .* \(actual .* \+\$0, log ratio /);
  // Move the size slider to its p90: the recompute is coefficient x delta, exactly.
  const size = sliders[3]!;
  size.value = String((w.quantiles.size.p90 - w.mu[3]) / w.sd[3]);
  size.listeners.input!();
  const t = row.log_ratio_terms;
  const base = t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
  const delta = w.coefficients[4] * (w.quantiles.size.p90 - row.features.size);
  const ratio = Math.min(2.0, Math.max(0.005, Math.exp(base + delta)));
  const expected = Math.max(1, Math.round(row.tvl_usd * ratio * row.age_multiplier));
  assert.ok(readout.textContent.includes('At these settings: ' + fmtUsd(expected)), readout.textContent);
  // Median preset on the category slider sets its z to the baked median.
  const presets = detail.all(e => e.attrs.class === 'whatif-preset' && e.text === 'median');
  assert.equal(presets.length, 4);
  presets[0]!.click();
  const zmed = (w.quantiles.category.p50 - w.mu[0]) / w.sd[0];
  assert.ok(Math.abs(parseFloat(sliders[0]!.value) - zmed) < 1e-9);
  // Reset restores every slider and the readout.
  page.byId('whatif-reset').click();
  sliders.forEach((s, j) => {
    const z0 = (row.features[keys[j]!] - w.mu[j]) / w.sd[j];
    assert.ok(Math.abs(parseFloat(s.value) - z0) < 1e-9);
  });
  assert.match(readout.textContent, /\+\$0, log ratio /);
});
