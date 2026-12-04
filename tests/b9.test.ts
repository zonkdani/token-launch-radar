import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot, type SnapshotProtocol } from '../lib/model.ts';

const input = process.env.B9_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const cov = baked.coverage;

// Independent re-implementation of the watchlist rule's exclusion codes.
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGE_NAMES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];
const WRAPPED_CATEGORIES = ['bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc'];
function codeOf(p: SnapshotProtocol): string {
  if ((p.category ?? '') === 'CEX') return 'cex';
  if (VERSIONED.test(p.name)) return 'versioned';
  const cat = (p.category ?? '').toLowerCase();
  if (WRAPPED_CATEGORIES.includes(cat)) return 'wrapped-category';
  const name = p.name.toLowerCase();
  if (/\b(wrapped|staked|staking)\b/.test(name)) return 'wrapped-name';
  if (EXCHANGE_NAMES.some((e) => name.startsWith(e))) return 'exchange-name';
  return 'watchlist-rule';
}
const isPreToken = (p: SnapshotProtocol) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
function quantile(xs: number[], p: number): number {
  const ordered = xs.toSorted((a, b) => a - b);
  const index = (ordered.length - 1) * p;
  const lower = Math.floor(index);
  return ordered[lower]! + (ordered[Math.ceil(index)]! - ordered[lower]!) * (index - lower);
}
const close = (actual: number, expected: number, tol = 1e-9) => assert.ok(Math.abs(actual - expected) < tol, `${actual} != ${expected}`);

test('B9 coverage accounts for every protocol in exactly one lane, per category, with reason codes', () => {
  const boardSlugs = new Set(board.map((r: { slug: string }) => r.slug));
  const expected = new Map<string, { board: number; live: number; setAside: number; reasons: Record<string, number> }>();
  const entry = (c: string | null) => {
    const k = c ?? 'Unknown';
    let e = expected.get(k);
    if (!e) { e = { board: 0, live: 0, setAside: 0, reasons: {} }; expected.set(k, e); }
    return e;
  };
  for (const p of snapshot.protocols) {
    if (boardSlugs.has(p.slug)) entry(p.category).board += 1;
    else if (!isPreToken(p)) entry(p.category).live += 1;
    else {
      const e = entry(p.category);
      e.setAside += 1;
      const code = codeOf(p);
      e.reasons[code] = (e.reasons[code] ?? 0) + 1;
    }
  }
  assert.equal(cov.totals.board, 226);
  assert.equal(cov.totals.live, 416);
  assert.equal(cov.totals.set_aside, 116);
  assert.equal(cov.totals.total, 758);
  assert.equal(cov.categories.length, expected.size);
  const byCat = new Map(cov.categories.map((c: any) => [c.category, c]));
  for (const [cat, e] of expected) {
    const got = byCat.get(cat)!;
    assert.equal(got.board, e.board, cat);
    assert.equal(got.live, e.live, cat);
    assert.equal(got.set_aside, e.setAside, cat);
    assert.deepEqual(got.reasons, e.reasons, cat);
  }
  // Every set-aside row carries its own code, and the code matches the rule.
  assert.equal(baked.set_aside.length, 116);
  for (const r of baked.set_aside) {
    const p = snapshot.protocols.find(p => p.slug === r.slug)!;
    assert.equal(r.reason_code, codeOf(p), r.slug);
  }
  // Reason codes are the only six the rule defines.
  const codes = new Set(baked.set_aside.map((r: any) => r.reason_code));
  assert.ok([...codes].every(c => ['cex', 'versioned', 'wrapped-category', 'wrapped-name', 'exchange-name', 'watchlist-rule'].includes(c)));
});

test('B9 per-category score distribution is the board rows\u2019 fitted log ratios', () => {
  for (const c of cov.categories) {
    const rows = baked.rows.filter((r: any) => (r.category ?? 'Unknown') === c.category);
    assert.equal(rows.length, c.board);
    if (rows.length === 0) {
      assert.equal(c.board_log_ratio, null);
      continue;
    }
    const logs = rows.map((r: any) => Math.log(r.fitted_ratio));
    close(c.board_log_ratio.median, quantile(logs, 0.5), 1e-12);
    close(c.board_log_ratio.min, Math.min(...logs), 1e-12);
    close(c.board_log_ratio.max, Math.max(...logs), 1e-12);
  }
});

// Load the actual B7 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b7ModelSource = execFileSync('git', ['show', '56ca239:lib/model.ts'], { encoding: 'utf8' });
const b7Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b7ModelSource)).toString('base64'));
const b7 = b7Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b7AppSource = execFileSync('git', ['show', '56ca239:dashboard/app.js'], { encoding: 'utf8' });

// Small stdlib-only DOM harness executes the entire unmodified app, including
// event handlers and B1-B7 renders. Real-browser checks supplement this harness.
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

test('B9 board.json is byte-identical to B7 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b7.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.coverage;
  // B10 (a later layer) adds the calibration explorer: strip it too.
  delete oldData.calibration_explorer;
  // B12–B16 (Radar-8, later layers) add the tour, the red-team map, the
  // provenance card and the slot picker: strip those too.
  delete oldData.red_team;
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  // B8 adds per-row rank quantiles: strip those too.
  oldData.rows.forEach((r: { rank_quantiles?: unknown }) => delete r.rank_quantiles);
  oldData.set_aside.forEach((r: { reason_code?: unknown }) => delete r.reason_code);
  assert.equal(JSON.stringify(oldData), JSON.stringify(b7.radar));
  const oldPage = dashboard(b7AppSource, b7Model.dataScript(b7.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});

test('B9 coverage panel renders the split and the set-aside tab shows each code', () => {
  const page = dashboard(appSource, dataScript(radar));
  assert.match(page.root.textContent, /Blind-spot coverage/);
  assert.match(page.root.textContent, /All 758 protocols in the snapshot sit in exactly one lane: 226 on the board, 416 live-token comparables, and 116 set aside/);
  assert.match(page.root.textContent, /Reason codes/);
  assert.match(page.root.textContent, /watchlist-rule/);
  const coverageTable = page.root.all(e => e.tag === 'table').find(t => t.textContent.includes('Board log-ratio median'))!;
  const rows = coverageTable.all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(rows.length, cov.categories.length);
  assert.equal(rows[0]!.children[0]!.textContent, cov.categories[0].category);
  assert.equal(Number(rows[0]!.children[1]!.textContent), cov.categories[0].board);
  // Set-aside tab: every row shows its reason code.
  const tab = page.root.all(e => e.tag === 'button' && e.text === 'Set aside')[0]!;
  tab.click();
  const codes = page.root.all(e => e.attrs.class === 'code').map(e => e.textContent);
  assert.equal(codes.length, 116);
  assert.deepEqual([...codes].sort(), baked.set_aside.map((r: any) => r.reason_code).sort());
});
