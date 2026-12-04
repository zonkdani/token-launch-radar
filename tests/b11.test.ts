import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, canonicalJson, dataScript, parseSnapshot } from '../lib/model.ts';

const input = process.env.B11_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);

// Load the actual B8 source without checking out, changing git state or writing
// files. Pin the base, rather than comparing the new implementation with itself.
const b8ModelSource = execFileSync('git', ['show', '666da33:lib/model.ts'], { encoding: 'utf8' });
const b8Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b8ModelSource)).toString('base64'));
const b8 = b8Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b8AppSource = execFileSync('git', ['show', '666da33:dashboard/app.js'], { encoding: 'utf8' });

// Small stdlib-only DOM harness executes the entire unmodified app, including
// event handlers and B1-B10 renders. Real-browser checks supplement this harness.
// This harness also records window keydown listeners and mocks localStorage and
// the clipboard, which B11's palette, notes and export need.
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
  select() { this.attrs.selected = 'true'; }
  all(predicate: (e: Element) => boolean): Element[] { return [...(predicate(this) ? [this] : []), ...this.children.flatMap(c => c.all(predicate))]; }
  serialize(): string { return JSON.stringify([this.tag, this.attrs, this.text, this.html, this.children.map(c => c.serialize())]); }
}
function dashboard(source: string, data: string, notes: Record<string, string> = {}) {
  const root = new Element('body');
  for (const id of ['board', 'rerun', 'top50', 'repro-status', 'hash-snap', 'hash-feat', 'hash-coef', 'hash-rank']) {
    const e = new Element('div'); e.setAttribute('id', id); root.appendChild(e);
  }
  const byId = (id: string) => root.all(e => e.attrs.id === id)[0]!;
  const blobs: Blob[] = [];
  const winListeners: Record<string, Function> = {};
  const localStore: Record<string, string> = { 'token-radar-notes-v1': JSON.stringify(notes) };
  const copied: { text: string | null } = { text: null };
  const context = vm.createContext({
    TextEncoder, URLSearchParams, Blob,
    URL: { createObjectURL(blob: Blob) { blobs.push(blob); return 'blob:local'; }, revokeObjectURL() {} },
    localStorage: {
      getItem(k: string) { return Object.prototype.hasOwnProperty.call(localStore, k) ? localStore[k]! : null; },
      setItem(k: string, v: string) { localStore[k] = String(v); },
      removeItem(k: string) { delete localStore[k]; },
    },
    navigator: { clipboard: { writeText(t: string) { copied.text = t; return Promise.resolve(); } } },
    document: { createElement: (tag: string) => new Element(tag), createTextNode(text: string) { const e = new Element('#text'); e.textContent = text; return e; }, getElementById: byId },
    window: { location: { hash: '', pathname: '/dashboard/index.html', search: '' }, history: { replaceState() {} }, addEventListener(k: string, fn: Function) { winListeners[k] = fn; } },
  });
  vm.runInContext(data, context);
  vm.runInContext(source, context);
  const table = () => root.all(e => e.tag === 'table')[0]!;
  return { root, byId, table, blobs, context, winListeners, localStore, copied };
}

test('B11 adds no build data: board and data.js are byte-identical to B8', () => {
  const bakedContext = vm.createContext({ window: {} });
  vm.runInContext(dataScript(radar), bakedContext);
  const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b8.board }) + '\n');
  // B11 adds no build data, but B12–B16 (Radar-8, later layers) add the tour,
  // the red-team map, the provenance card and the slot picker: strip those.
  const oldData = structuredClone(baked);
  delete oldData.red_team;
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  assert.equal(JSON.stringify(oldData), JSON.stringify(b8.radar));
  const oldPage = dashboard(b8AppSource, b8Model.dataScript(b8.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});

test('B11 Ctrl+K opens the palette, filters to a row, Enter jumps to it, Esc closes', () => {
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.byId('palette').attrs.class, 'palette');
  page.winListeners.keydown!({ key: 'k', ctrlKey: true, preventDefault() {} });
  assert.equal(page.byId('palette').attrs.class, 'palette open');
  const input = page.byId('palette-input');
  input.value = 'steakhouse';
  input.listeners.input!();
  const items = page.byId('palette-list').children;
  assert.ok(items.length >= 1);
  assert.match(items[0]!.textContent, /Steakhouse Financial/);
  input.listeners.keydown!({ key: 'Enter', preventDefault() {} });
  assert.equal(page.byId('palette').attrs.class, 'palette');
  assert.match(page.byId('detail').textContent, /Steakhouse Financial/);
  page.winListeners.keydown!({ key: 'k', ctrlKey: true, preventDefault() {} });
  assert.equal(page.byId('palette').attrs.class, 'palette open');
  input.listeners.keydown!({ key: 'Escape', preventDefault() {} });
  assert.equal(page.byId('palette').attrs.class, 'palette');
});

test('B11 judge notes persist in localStorage and survive reopening the row', () => {
  const page = dashboard(appSource, dataScript(radar));
  const firstRow = page.table().all(e => e.tag === 'tbody')[0]!.children[0]!;
  firstRow.click();
  assert.match(page.byId('detail').textContent, /Rank 1 of 226/);
  const noteInput = page.byId('judge-note-input');
  noteInput.value = 'Top rank is TVL size, not momentum — verify before trusting it.';
  page.byId('judge-note-save').click();
  assert.equal(page.byId('judge-note-status').textContent, 'Saved');
  const stored = JSON.parse(page.localStore['token-radar-notes-v1']!);
  const slugs = Object.keys(stored);
  assert.equal(slugs.length, 1);
  assert.equal(stored[slugs[0]!], 'Top rank is TVL size, not momentum — verify before trusting it.');
  page.byId('detail').close();
  firstRow.click();
  assert.equal(page.byId('judge-note-input').value, 'Top rank is TVL size, not momentum — verify before trusting it.');
});

test('B11 review packet export is deterministic and hash-chained after the rank hash', async () => {
  const bakedContext = vm.createContext({ window: {} });
  vm.runInContext(dataScript(radar), bakedContext);
  const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
  const first = baked.rows[0];
  const page = dashboard(appSource, dataScript(radar), { [first.slug]: 'Top rank is TVL size, not momentum.' });
  page.winListeners.keydown!({ key: 'k', ctrlKey: true, preventDefault() {} });
  const input = page.byId('palette-input');
  input.value = 'export';
  input.listeners.input!();
  const items = page.byId('palette-list').children;
  assert.match(items[0]!.textContent, /Export review packet/);
  input.listeners.keydown!({ key: 'Enter', preventDefault() {} });
  assert.equal(page.byId('export-dialog').open, true);
  const text = page.byId('packet-text');
  assert.match(text.value, /# Token Radar review packet/);
  assert.match(text.value, new RegExp(first.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(text.value, /Top rank is TVL size, not momentum\./);
  assert.match(text.value, /Hash chain: snap [0-9a-f]{64} \/ feat [0-9a-f]{64} \/ coef [0-9a-f]{64} \/ rank [0-9a-f]{64}/);
  assert.match(page.byId('packet-hash').textContent, /Packet sha256: [0-9a-f]{64} \(chained after the rank hash\)/);
  // JSON view: the packet hash recomputes exactly from the packet, chained after rank.
  const jsonButton = page.root.all(e => e.tag === 'button' && e.text === 'JSON')[0]!;
  jsonButton.click();
  const packet = JSON.parse(page.byId('packet-text').value);
  const hash = packet.packet_sha256;
  delete packet.packet_sha256;
  const expected = createHash('sha256').update(canonicalJson({ previous: baked.hashes.rank, data: packet })).digest('hex');
  assert.equal(hash, expected);
  assert.equal(packet.tagged_rows.length, 1);
  assert.equal(packet.tagged_rows[0].slug, first.slug);
  // Copy writes exactly the textarea's text to the clipboard.
  page.byId('packet-copy').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(page.copied.text, page.byId('packet-text').value);
});

test('B11 palette actions toggle sorts and open the comparator for a selected pair', () => {
  const page = dashboard(appSource, dataScript(radar));
  page.winListeners.keydown!({ key: 'k', ctrlKey: true, preventDefault() {} });
  const input = page.byId('palette-input');
  input.value = 'conservative';
  input.listeners.input!();
  input.listeners.keydown!({ key: 'Enter', preventDefault() {} });
  assert.equal(page.byId('conservative-sort').attrs['aria-pressed'], 'true');
  // Tick two rows, then the comparator action appears and opens the panel.
  const checks = page.table().all(e => e.attrs.class === 'cmp-check');
  checks[0]!.checked = true; checks[0]!.listeners.change!();
  const second = page.table().all(e => e.attrs.class === 'cmp-check')[1]!;
  second.checked = true; second.listeners.change!();
  page.winListeners.keydown!({ key: 'k', ctrlKey: true, preventDefault() {} });
  input.value = 'comparator';
  input.listeners.input!();
  const items = page.byId('palette-list').children;
  assert.ok(items.some(i => i.textContent.includes('Open comparator')));
  input.listeners.keydown!({ key: 'Enter', preventDefault() {} });
  assert.match(page.root.textContent, /Score gap by term/);
});
