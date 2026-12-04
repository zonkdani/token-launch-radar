import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';
import { dashboard } from './harness.ts';

const input = process.env.B14_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));

const DRIVER_LABEL: Record<string, string> = {
  category_term: 'category', growth_term: '7-day growth', chain_term: 'chains', size_term: 'size (log TVL)',
};
const TERMS = ['category_term', 'growth_term', 'chain_term', 'size_term'];

function expectedLine(row: any): string {
  const t = row.log_ratio_terms;
  let bestKey = TERMS[0]!;
  for (const k of TERMS) if (Math.abs(t[k]) > Math.abs(t[bestKey])) bestKey = k;
  const v = t[bestKey];
  const driver = (v >= 0 ? 'led by ' : 'held back most by ') + DRIVER_LABEL[bestKey] + ' ' + (v >= 0 ? '+' : '') + v.toFixed(2);
  const band = '90% bootstrap band #' + row.rank_quantiles[0] + '–#' + row.rank_quantiles[8];
  const n = baked.coverage.categories.find((c: any) => c.category === row.category)!.board;
  const blind = n < 5
    ? 'thin category: only ' + n + ' board row' + (n === 1 ? '' : 's') + ' in ' + row.category
    : row.category + ' is well covered (' + n + ' board rows)';
  let best: any = null;
  for (const a of baked.red_team.attacks) {
    for (const m of a.movers) {
      if (m.slug !== row.slug) continue;
      const delta = Math.abs(m.from_rank - (m.to_rank === null ? 11 : m.to_rank));
      if (!best || delta > best.delta) best = { delta, attack: a, mover: m };
    }
  }
  const trigger = !best
    ? 'no red-team attack moves it'
    : 're-rank trigger: ' + best.attack.label.charAt(0).toLowerCase() + best.attack.label.slice(1)
      + ' moves it #' + best.mover.from_rank + ' → ' + (best.mover.to_rank === null ? 'out of the top 10' : '#' + best.mover.to_rank);
  return driver + '; ' + band + '; ' + blind + '; ' + trigger + '.';
}

test('B14 decision card renders the top 5 with the four-way fused line', () => {
  const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
  const page = dashboard(appSource, dataScript(radar));
  const panel = page.byId('decision-card');
  assert.ok(panel, 'no #decision-card');
  assert.match(page.root.textContent, /Decision card: the top 5, in one screen/);
  const items = panel.all(e => e.tag === 'li');
  assert.equal(items.length, 5);
  baked.rows.slice(0, 5).forEach((row: any, i: number) => {
    const text = items[i]!.textContent;
    assert.ok(text.includes('#' + row.rank + ' ' + row.name), row.name);
    assert.ok(text.includes(expectedLine(row)), 'line mismatch for ' + row.name + ': ' + text);
  });
  assert.ok(panel.all(e => e.tag === 'button').some(b => b.textContent === 'Print this card'));
});

test('B14 decision card is honest about uncertainty: wide bands and real triggers', () => {
  // At least one top-5 row has a bootstrap band wider than 50 ranks, and at
  // least one has a red-team trigger — if every line were "certain, unmoved"
  // the card would be a poster, not a brief.
  const lines = baked.rows.slice(0, 5).map((r: any) => expectedLine(r));
  assert.ok(lines.some((l: string) => {
    const m = l.match(/band #(\d+)–#(\d+)/)!;
    return Number(m[2]) - Number(m[1]) > 50;
  }), 'no wide band in the top 5');
  assert.ok(lines.some((l: string) => l.includes('re-rank trigger:')), 'no trigger in the top 5');
  assert.ok(lines.every((l: string) => l.includes('bootstrap band #')), 'band missing');
  assert.ok(lines.every((l: string) => l.includes('well covered') || l.includes('thin category')), 'coverage flag missing');
});

// B14 adds no generator fields, so the baked data must equal the B13 build
// exactly; the board table must be unchanged too.
const b13ModelSource = execFileSync('git', ['show', 'a6bd12c:lib/model.ts'], { encoding: 'utf8' });
const b13Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b13ModelSource)).toString('base64'));
const b13 = b13Model.buildRadar(snapshot);
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');
const b13AppSource = execFileSync('git', ['show', 'a6bd12c:dashboard/app.js'], { encoding: 'utf8' });

test('B14 board.json is byte-identical to B13 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b13.board }) + '\n');
  // B14 adds no generator fields; B12, B16, B15 (later Radar-8 layers) add
  // the tour, the provenance card and the slot picker: strip those, keep the
  // red-team map, which the B13 base already carries.
  const oldData = structuredClone(baked);
  delete oldData.tour;
  delete oldData.provenance;
  delete oldData.slot_picker;
  assert.equal(JSON.stringify(oldData), JSON.stringify(b13.radar));
  const oldPage = dashboard(b13AppSource, b13Model.dataScript(b13.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});
