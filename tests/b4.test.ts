import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { ageDays, buildBoard, buildRadar, canonicalJson, dataScript, hashStages, parseSnapshot, reproductionStages } from '../lib/model.ts';

// Node 22, stdlib only. Override B4_SNAPSHOT to test another sealed input.
const input = process.env.B4_SNAPSHOT ?? '/home/hatch/workspace/makefun-token-radar/token-radar-01-kit/input/snapshot.json';
const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar, calibration, fit } = buildRadar(snapshot);
const source = dataScript(radar);
const context = vm.createContext({ window: {} });
vm.runInContext(source, context);
const replay = context.window.RADAR_REPLAY;
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test('canonical JSON sorts nested and integer-like keys, preserves arrays and UTF-8', () => {
  assert.equal(canonicalJson({ z: [2, 1], a: { 2: 'é', 10: '🚀' } }), '{"a":{"10":"🚀","2":"é"},"z":[2,1]}');
  assert.equal(replay.canonicalJson({ b: -0, a: null }), '{"a":null,"b":0}');
});

test('pure-JS SHA-256 matches node:crypto at padding boundaries and on Unicode', () => {
  const app = readFileSync(resolve('dashboard/app.js'), 'utf8');
  assert.doesNotMatch(app, /crypto\.subtle/);
  const shaContext = vm.createContext({ TextEncoder });
  vm.runInContext(app.slice(0, app.indexOf('  var DATA = window.RADAR;')) + 'globalThis.hash = sha256;})();', shaContext);
  for (const value of ['', 'abc', 'é / 🚀 / 中文', ...[55, 56, 63, 64, 65, 127, 128, 1000000].map((n) => 'a'.repeat(n))]) {
    assert.equal(shaContext.hash(value), createHash('sha256').update(value).digest('hex'));
  }
});

test('standalone browser source re-fits all stages from raw snapshot', () => {
  assert.doesNotMatch(source, /Date\.|Math\.random|createHash|node:crypto/);
  const actual = replay.stages(context.window.RADAR.snapshot, context.window.RADAR.model);
  assert.equal(actual.snap.protocols.length, 758);
  assert.equal(actual.feat.length, 226);
  assert.ok(actual.feat.every((row: number[]) => row.length === 4 && row.every(Number.isFinite)));
  assert.deepEqual(plain(actual), reproductionStages(snapshot, radar.model, calibration, fit));
  assert.deepEqual(hashStages(actual), radar.hashes);
  assert.deepEqual(plain(actual.rank), board.map((r) => ({ symbol: r.symbol ?? r.slug, score: r.implied_value_usd, rank: r.rank })));
  // Re-running is independent of all baked scores and hashes.
  context.window.RADAR.rows[0].implied_value_usd = -1;
  assert.deepEqual(plain(replay.stages(context.window.RADAR.snapshot, context.window.RADAR.model)), plain(actual));
});

test('1e-12 inference grid preserves every existing integer score and rank', () => {
  const rawBoard = buildBoard(snapshot, calibration, { coefficients: fit.coefficients, validation: fit.validation }, radar.model);
  assert.deepEqual(board.map((r) => [r.slug, r.rank, r.implied_value_usd]), rawBoard.map((r) => [r.slug, r.rank, r.implied_value_usd]));
  assert.deepEqual(fit.validation, radar.validation);
});

test('hash chain propagates payload changes downstream', () => {
  const stages = reproductionStages(snapshot, radar.model);
  for (const [index, key] of ['snap', 'feat', 'coef', 'rank'].entries()) {
    const changed = structuredClone(stages);
    if (key === 'snap') changed.snap.source += ' tampered';
    if (key === 'feat') changed.feat[0]![0]! += 1;
    if (key === 'coef') changed.coef[0]! += 1;
    if (key === 'rank') changed.rank[0]!.score += 1;
    const hashes = hashStages(changed);
    for (const [i, stage] of ['snap', 'feat', 'coef', 'rank'].entries()) {
      assert.equal(hashes[stage] === radar.hashes[stage], i < index);
    }
  }
});

test('score ties sort by symbol, with a stable slug fallback', () => {
  const p = snapshot.protocols.find((p) => p.slug === board[0]!.slug)!;
  const tied = { ...snapshot, watchlist: ['z', 'a'], protocols: [{ ...p, slug: 'z', symbol: 'AAA' }, { ...p, slug: 'a', symbol: 'ZZZ' }] };
  assert.deepEqual(buildBoard(tied, calibration, fit, radar.model).map((r) => r.slug), ['z', 'a']);
});

test('civil-day age calculation handles leap years, missing dates and clamping', () => {
  assert.equal(ageDays('2024-03-01', '2024-02-28'), 2);
  assert.equal(ageDays('2023-03-01', '2023-02-28'), 1);
  assert.equal(ageDays('2000-03-01', '2000-02-28'), 2);
  assert.equal(ageDays('1900-03-01', '1900-02-28'), 1);
  assert.equal(ageDays('2026-01-01', '2026-01-02'), 0);
  assert.equal(ageDays('2026-01-01', null), null);
  assert.equal(ageDays('2026-01-01', 'garbage'), null);
});
