import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { buildRadar, dataScript, parseSnapshot } from '../lib/model.ts';
import { dashboard } from './harness.ts';

const input = process.env.B12_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const bakedContext = vm.createContext({ window: {} });
vm.runInContext(dataScript(radar), bakedContext);
const baked = JSON.parse(JSON.stringify(bakedContext.window.RADAR));
const appSource = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');

test('B12 tour: six fixed-duration steps, 60 seconds total, changelog first', () => {
  const tour = baked.tour;
  assert.equal(tour.steps.length, 6);
  assert.equal(tour.total_seconds, 60);
  assert.equal(tour.steps.reduce((s: number, st: any) => s + st.seconds, 0), 60);
  assert.deepEqual(tour.steps.map((s: any) => s.id), ['whats-new', 'top-10', 'attribution', 'bands', 'red-team', 'decision']);
  for (const st of tour.steps) {
    assert.ok(typeof st.title === 'string' && st.title.length > 0, st.id);
    assert.ok(typeof st.body === 'string' && st.body.length > 20, st.id);
    assert.ok(Number.isInteger(st.seconds) && st.seconds > 0, st.id);
    assert.ok(st.panel_id === null || typeof st.panel_id === 'string', st.id);
  }
  assert.equal(tour.steps[0]!.panel_id, null);
  assert.match(tour.steps[0]!.body, /Radar-7/);
  assert.match(tour.steps[0]!.body, /B13/);
  assert.match(tour.steps[0]!.body, /B14/);
  assert.match(tour.steps[0]!.body, /B12/);
  assert.match(tour.steps[0]!.body, /model is unchanged/);
  // The changelog's worst-tau figure is the red-team map's own stability score.
  assert.ok(tour.steps[0]!.body.includes(baked.red_team.stability.min_tau.toFixed(2)));
  assert.ok(tour.steps[0]!.body.includes(baked.red_team.stability.mean_tau.toFixed(2)));
});

test('B12 tour bodies are composed from the frozen numbers, not hardcoded', () => {
  const tour = baked.tour;
  // Step 2 names the actual top 3.
  const top3 = baked.rows.slice(0, 3).map((r: any) => r.name);
  for (const name of top3) assert.ok(tour.steps[1]!.body.includes(name), name);
  // Step 4 states the independently computed median bootstrap width.
  const widths = baked.rows.map((r: any) => r.rank_quantiles[8] - r.rank_quantiles[0]).sort((a: number, b: number) => a - b);
  const med = widths[Math.floor(widths.length / 2)];
  assert.ok(tour.steps[3]!.body.includes(String(med)), 'median width ' + med);
  // Step 5 names the worst attack — the red-team attack with the lowest tau.
  let worst = baked.red_team.attacks[0];
  for (const a of baked.red_team.attacks) if (a.tau < worst.tau) worst = a;
  assert.ok(tour.steps[4]!.body.includes(worst.tau.toFixed(2)), worst.name);
  assert.ok(tour.steps[4]!.body.toLowerCase().includes(worst.label.toLowerCase().slice(0, 12)), worst.label);
  // Every non-null panel_id is a real element id on the rendered page.
  const page = dashboard(appSource, dataScript(radar));
  for (const st of tour.steps) {
    if (st.panel_id === null) continue;
    assert.ok(page.byId(st.panel_id), st.id + ' -> #' + st.panel_id + ' missing');
  }
});

test('B12 tour autoplays through all six steps, spotlights each panel, then ends', () => {
  const page = dashboard(appSource, dataScript(radar));
  assert.ok(page.byId('tour-start'), 'no #tour-start button');
  assert.equal(page.pendingTimers(), 0);
  page.byId('tour-start').click();
  let card = page.byId('tour-card');
  assert.ok(card, 'no tour card after start');
  assert.match(card.textContent, /step 1 of 6/);
  assert.match(card.textContent, /What's new in this entry vs Radar-7/);
  assert.equal(page.pendingTimers(), 1);
  const spots: [string, string][] = [
    ['board-table', 'The top 10'],
    ['model-panel', 'Why each token ranks where it does'],
    ['bands-panel', 'How uncertain the ranks are'],
    ['red-team-panel', 'Where the ranking breaks'],
    ['decision-card', 'The top 5, in one screen'],
  ];
  spots.forEach(([panelId, title], i) => {
    page.runTimers(1);
    card = page.byId('tour-card');
    assert.ok(card, 'tour card gone at step ' + (i + 2));
    assert.match(card.textContent, new RegExp('step ' + (i + 2) + ' of 6'));
    assert.match(card.textContent, new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    const target = page.byId(panelId);
    assert.ok(target.className.includes('tour-spot'), panelId + ' not spotlighted');
    assert.equal(target.attrs['data-scrolled'], 'yes', panelId + ' not scrolled into view');
  });
  // The sixth timer ends the tour: card gone, no timers left.
  page.runTimers(1);
  assert.equal(page.byId('tour-card'), undefined);
  assert.equal(page.pendingTimers(), 0);
});

test('B12 tour stops on demand and leaves no timer behind', () => {
  const page = dashboard(appSource, dataScript(radar));
  page.byId('tour-start').click();
  page.runTimers(1); // step 2
  assert.ok(page.byId('tour-card'));
  page.byId('tour-stop').click();
  assert.equal(page.byId('tour-card'), undefined);
  assert.equal(page.pendingTimers(), 0);
  // Restarting after a stop works from step 1 again.
  page.byId('tour-start').click();
  assert.match(page.byId('tour-card').textContent, /step 1 of 6/);
});

// B12 adds the tour to the generator, so the baked data must equal the B14
// build plus exactly that field; the board table must be unchanged too.
const b14ModelSource = execFileSync('git', ['show', 'bc6c0ae:lib/model.ts'], { encoding: 'utf8' });
const b14Model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(b14ModelSource)).toString('base64'));
const b14 = b14Model.buildRadar(snapshot);
const b14AppSource = execFileSync('git', ['show', 'bc6c0ae:dashboard/app.js'], { encoding: 'utf8' });

test('B12 board.json is byte-identical to B14 and old data is preserved', () => {
  assert.equal(JSON.stringify({ rows: board }) + '\n', JSON.stringify({ rows: b14.board }) + '\n');
  const oldData = structuredClone(baked);
  delete oldData.tour;
  // B16, B15 (later Radar-8 layers) add the provenance card and the slot
  // picker: strip those too, keep the red-team map, which the B14 base has.
  delete oldData.provenance;
  delete oldData.slot_picker;
  assert.equal(JSON.stringify(oldData), JSON.stringify(b14.radar));
  const oldPage = dashboard(b14AppSource, b14Model.dataScript(b14.radar));
  const page = dashboard(appSource, dataScript(radar));
  assert.equal(page.table().serialize(), oldPage.table().serialize());
});
