import assert from 'node:assert/strict';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { zip } from '../build.mjs';
import { applyRule } from '../gen-particles.mjs';
import { findCalls, parseLang } from '../validate.mjs';

test('applyRule caps counts, lifetimes and removes collision', () => {
  const file = {
    format_version: '1.26.10',
    particle_effect: {
      components: {
        'minecraft:emitter_rate_manual': { max_particles: 200 },
        'minecraft:particle_lifetime_expression': { max_lifetime: 9 },
        'minecraft:particle_motion_collision': { collision_radius: 0.1 },
      },
    },
  };
  applyRule(file, { max: 60, life: 5, noCollision: true });
  const c = file.particle_effect.components;
  assert.equal(c['minecraft:emitter_rate_manual'].max_particles, 60);
  assert.equal(c['minecraft:particle_lifetime_expression'].max_lifetime, 5);
  assert.equal(c['minecraft:particle_motion_collision'], undefined);
  assert.equal(file.format_version, '1.10.0');

  const expr = {
    particle_effect: {
      components: {
        'minecraft:emitter_rate_instant': { num_particles: 'variable.count' },
        'minecraft:particle_lifetime_expression': { max_lifetime: 'math.random(10, 15)' },
      },
    },
  };
  applyRule(expr, { instScale: 0.5, lifeScale: 0.6 });
  const e = expr.particle_effect.components;
  assert.equal(e['minecraft:emitter_rate_instant'].num_particles, 'math.max(1, math.floor((variable.count) * 0.5))');
  assert.equal(e['minecraft:particle_lifetime_expression'].max_lifetime, '(math.random(10, 15)) * 0.6');
});

test('applyRule never raises a count above vanilla', () => {
  const file = { particle_effect: { components: { 'minecraft:emitter_rate_manual': { max_particles: 25 } } } };
  applyRule(file, { max: 60 });
  assert.equal(file.particle_effect.components['minecraft:emitter_rate_manual'].max_particles, 25);
});

test('findCalls counts top-level arguments', () => {
  const src = "tr('na.a'); msg('na.b', x, f(1, 2), { a: 1, b: 2 }); tr('na.c', 'a,b', `x,${y}`)";
  assert.deepEqual(findCalls(src), [
    { key: 'na.a', args: 0 },
    { key: 'na.b', args: 3 },
    { key: 'na.c', args: 2 },
  ]);
});

test('parseLang skips comments and keeps "=" in values', () => {
  const t = parseLang('## comment\na.b=x=y\n\nc=%s 1\r\n');
  assert.equal(t.get('a.b'), 'x=y');
  assert.equal(t.get('c'), '%s 1');
  assert.equal(t.size, 2);
});

test('zip writes entries that inflate back to the input', () => {
  const data = Buffer.from('hello hello hello hello 你好'.repeat(20));
  const archive = zip([{ name: 'dir/' }, { name: 'dir/a.txt', data }]);
  // Second local header starts after the first (directory) entry: 30 + name length.
  const off = 30 + 'dir/'.length;
  assert.equal(archive.readUInt32LE(off), 0x04034b50);
  const method = archive.readUInt16LE(off + 8);
  const size = archive.readUInt32LE(off + 18);
  const nameLen = archive.readUInt16LE(off + 26);
  assert.equal(archive.toString('utf8', off + 30, off + 30 + nameLen), 'dir/a.txt');
  const body = archive.subarray(off + 30 + nameLen, off + 30 + nameLen + size);
  assert.deepEqual(method === 8 ? zlib.inflateRawSync(body) : body, data);
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  assert.equal(archive.readUInt16LE(archive.length - 22 + 10), 2);
});
