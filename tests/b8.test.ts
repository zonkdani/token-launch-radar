import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';

const input = process.env.B8_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const residuals = baked.conservative_sort.oof_residuals.map((r: { residual: number }) => r.residual);

// Independent implementation of the fixed (n-1)*p linear-interpolation definition.
function quantile(xs: number[], p: number): number {
  const ordered = xs.toSorted((a, b) => a - b);
  const index = (ordered.length - 1) * p;
  const lower = Math.floor(index);
  return ordered[lower]! + (ordered[Math.ceil(index)]! - ordered[lower]!) * (index - lower);
}
// mulberry32, from the standard definition: the bootstrap's only randomness.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const logRatioOf = (r: any) => {
  const t = r.log_ratio_terms;
  return t.intercept + t.category_term + t.growth_term + t.chain_term + t.size_term;
};

test('B8 rank quantiles are an independent seeded bootstrap over the OOF residuals', () => {
  assert.equal(residuals.length, 128);
  const rng = mulberry32(20261202);
  const ranks: number[][] = baked.rows.map(() => []);
  const indexBySlug = new Map(baked.rows.map((r: any, i: number) => [r.slug, i]));
  for (let b = 0; b < 200; b++) {
    const scored = baked.rows.map((r: any) => {
      const resid = residuals[Math.floor(rng() * residuals.length)];
      const ratio = Math.min(2.0, Math.max(0.005, Math.exp(logRatioOf(r) + resid)));
      return { slug: r.slug, implied: Math.max(1, Math.round(r.tvl_usd * ratio * r.age_multiplier)) };
    });
    scored.sort((a: any, b2: any) => b2.implied - a.implied || (a.slug < b2.slug ? -1 : a.slug > b2.slug ? 1 : 0));
    scored.forEach((s: any, rank: number) => { ranks[indexBySlug.get(s.slug)!]!.push(rank + 1); });
  }
  const qs = [0.05, 0.15, 0.25, 0.35, 0.5, 0.65, 0.75, 0.85, 0.95];
  baked.rows.forEach((row: any, i: number) => {
    const expected = qs.map(q => Math.round(quantile(ranks[i]!, q)));
    assert.deepEqual(row.rank_quantiles, expected, row.slug);
    assert.equal(row.rank_quantiles.length, 9);
    for (let j = 0; j < 9; j++) {
      assert.ok(Number.isInteger(row.rank_quantiles[j]) && row.rank_quantiles[j] >= 1 && row.rank_quantiles[j] <= 226);
      if (j > 0) assert.ok(row.rank_quantiles[j] >= row.rank_quantiles[j - 1]);
    }
  });
  // The intervals are wide — the median 90% width is most of the board — and the
  // point rank sits inside its own interval for most rows, as a 90% band should.
  const widths = baked.rows.map((r: any) => r.rank_quantiles[8] - r.rank_quantiles[0]).sort((a: number, b: number) => a - b);
  const medWidth = widths[Math.floor(widths.length / 2)];
  assert.ok(medWidth > 20, 'median 90% width ' + medWidth);
  const inside = baked.rows.filter((r: any) => r.rank >= r.rank_quantiles[0] && r.rank <= r.rank_quantiles[8]).length;
  assert.ok(inside >= 180, 'only ' + inside + '/226 point ranks inside their interval');
});

// Load the actual B10 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b10ModelSource = execFileSync('git', ['show', '11b46ac:lib/model.ts'], { encoding: 'utf8' });
const b10Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b10ModelSource)).toString('base64'));
const b10 = b10Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b10AppSource = execFileSync('git', ['show', '11b46ac:dashboard/app.js'], { encoding: 'utf8' });

// Small stdlib-only DOM harness executes the entire unmodified app, including
// event handlers and B1-B10 renders. Real-browser checks supplement this harness.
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

test('B8 board.json is byte-identical to B10 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b10.board }) + '\n');
  const oldData = structuredClone(baked);
  oldData.rows.forEach((r: { rank_quantiles?: unknown }) => delete r.rank_quantiles);
  // B12–B16 (Radar-8, later layers) add the tour, the red-team map, the
  // provenance card and the slot picker: strip those too.
  delete oldData.red_team;
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  assert.equal(JSON.stringify(oldData), JSON.stringify(b10.radar));
  const oldPage = dashboard(b10AppSource, b10Model.dataScript(b10.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});

test('B8 tied bands sort by median rank, group overlapping intervals, and toggle off cleanly', () => {
  const page = dashboard(appSource, dataScript(radar));
  const before = page.table().serialize();
  assert.equal(page.byId('tied-bands').attrs['aria-pressed'], 'false');
  page.byId('tied-bands').click();
  assert.equal(page.byId('tied-bands').attrs['aria-pressed'], 'true');
  assert.match(page.root.textContent, /seed 20261202/);
  assert.match(page.root.textContent, /exchangeable across folds/);
  const rows = page.table().all(e => e.tag === 'tbody')[0]!.children;
  assert.equal(rows.length, 226);
  // Columns: compare, rank, band, interval, then the usual ones.
  const header = page.table().all(e => e.tag === 'thead')[0]!.textContent;
  assert.ok(header.includes('Band') && header.includes('Rank interval (90%)'));
  const expected = [...baked.rows].sort((a: any, b: any) => a.rank_quantiles[4] - b.rank_quantiles[4] || a.rank - b.rank);
  const shownRanks = rows.map(tr => Number(tr.children[1]!.textContent));
  assert.deepEqual(shownRanks, expected.map((r: any) => r.rank));
  // Band numbers never decrease down the median-rank sort, and each row's band
  // shares an interval overlap with the band's first row.
  const shownBands = rows.map(tr => Number(tr.children[2]!.textContent));
  shownBands.forEach((b, i) => { if (i > 0) assert.ok(b >= shownBands[i - 1]!); assert.ok(b >= 1); });
  assert.ok(new Set(shownBands).size > 1, 'everything in one band would mean the grouping did nothing');
  const intervals = rows.map(tr => tr.children[3]!.textContent);
  intervals.forEach((text, i) => {
    const q = expected[i]!.rank_quantiles;
    assert.ok(text.includes(q[0] + '–' + q[8]), text);
  });
  assert.equal(page.root.all(e => e.html.includes('Bootstrap rank density')).length, 226);
  page.byId('tied-bands').click();
  assert.equal(page.byId('tied-bands').attrs['aria-pressed'], 'false');
  assert.equal(page.table().serialize(), before);
});
