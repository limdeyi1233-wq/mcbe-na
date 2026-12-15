import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chunkKey,
  facingFromYaw,
  parseChunkKey,
  parseIdList,
  sanitize,
  TickTimer,
  toChunk,
  topEntries,
} from '../../packs/behavior_pack/scripts/lib/core.js';

test('sanitize keeps the default shape, types and bounds', () => {
  const defaults = { a: 5, b: true, c: 'x', nested: { n: 10, f: 1.5 } };
  const bounds = { a: [1, 9], nested: { n: [0, 20] } };
  assert.deepEqual(sanitize(defaults, { a: 50, b: 'yes', c: 3, extra: 1, nested: { n: -4, f: 2.25 } }, bounds), {
    a: 9,
    b: true,
    c: 'x',
    nested: { n: 0, f: 2.25 },
  });
  assert.deepEqual(sanitize(defaults, null, bounds), defaults);
  assert.equal(sanitize(defaults, { a: '7.6' }, bounds).a, 8, 'numeric strings are accepted and rounded');
  assert.equal(sanitize(defaults, { a: Number.NaN }, bounds).a, 5);
});

test('parseIdList normalises ids and drops junk', () => {
  assert.deepEqual(parseIdList(' Diamond, minecraft:emerald，foo:bar  bad id!; '), [
    'minecraft:diamond',
    'minecraft:emerald',
    'foo:bar',
    'minecraft:bad',
  ]);
  assert.deepEqual(parseIdList(''), []);
});

test('chunk coordinates follow Minecraft rounding for negative positions', () => {
  assert.equal(toChunk(0), 0);
  assert.equal(toChunk(15.9), 0);
  assert.equal(toChunk(16), 1);
  assert.equal(toChunk(-0.1), -1);
  assert.equal(toChunk(-16), -1);
  assert.equal(toChunk(-16.5), -2);
  assert.deepEqual(parseChunkKey(chunkKey({ x: -20, z: 40 })), { cx: -2, cz: 2 });
});

test('facingFromYaw maps Bedrock yaw to compass directions', () => {
  assert.equal(facingFromYaw(0), 's');
  assert.equal(facingFromYaw(90), 'w');
  assert.equal(facingFromYaw(180), 'n');
  assert.equal(facingFromYaw(-180), 'n');
  assert.equal(facingFromYaw(-90), 'e');
  assert.equal(facingFromYaw(270), 'e');
  assert.equal(facingFromYaw(-45), 'se');
  assert.equal(facingFromYaw(359), 's');
});

test('TickTimer reports TPS and ignores pauses', () => {
  const timer = new TickTimer(1200);
  let now = 1000;
  for (let i = 0; i < 100; i++) timer.tick((now += 50));
  assert.equal(timer.tps(20), 20);
  for (let i = 0; i < 40; i++) timer.tick((now += 100));
  assert.ok(Math.abs(timer.tps(20) - 10) < 1e-9, 'slow ticks halve TPS');
  timer.tick((now += 30_000)); // game paused for 30 s
  for (let i = 0; i < 19; i++) timer.tick((now += 100));
  assert.ok(Math.abs(timer.tps(20) - 1000 / ((19 * 100 + 50) / 20)) < 1e-9, 'the pause counts as one normal tick');
  assert.equal(new TickTimer().tps(20), 20, 'no data means healthy');
});

test('topEntries sorts by count', () => {
  const m = new Map([
    ['a', 1],
    ['b', 5],
    ['c', 3],
  ]);
  assert.deepEqual(topEntries(m, 2), [
    ['b', 5],
    ['c', 3],
  ]);
});
