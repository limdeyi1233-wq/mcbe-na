// Runs the real behavior pack scripts against the mocked game API (see register.mjs) and checks
// what they do over simulated time. This is no substitute for testing in Minecraft, but it
// catches runtime errors and checks the cleanup, limiter, lag guard, commands and menus.

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  advance,
  CustomCommandStatus,
  errors,
  Player,
  PlayerPermissionLevel,
  system,
  world,
} from '@minecraft/server';
import { responses, shown } from '@minecraft/server-ui';

after(() => assert.deepEqual(errors, [], 'no callback threw'));

/** All translate keys inside a RawMessage. */
function keys(message) {
  const out = [];
  const visit = (m) => {
    if (!m || typeof m !== 'object') return;
    if (m.translate) out.push(m.translate);
    if (Array.isArray(m.rawtext)) m.rawtext.forEach(visit);
    if (m.with && !Array.isArray(m.with)) visit(m.with);
  };
  visit(message);
  return out;
}
const allKeys = (messages) => messages.flatMap(keys);

const overworld = world.getDimension('minecraft:overworld');
const commands = new Map();

// Importing main.js registers its listeners, exactly as the game does at startup.
await import('../../packs/behavior_pack/scripts/main.js');
const { config } = await import('../../packs/behavior_pack/scripts/modules/config.js');
const { getTps } = await import('../../packs/behavior_pack/scripts/modules/tps.js');
const { stats } = await import('../../packs/behavior_pack/scripts/modules/scanner.js');

const op = new Player('Admin', overworld, { x: 0.5, y: 64, z: 0.5 }, PlayerPermissionLevel.Operator);
const member = new Player('Guest', overworld, { x: 3.5, y: 64, z: 3.5 }, PlayerPermissionLevel.Member);

test('commands register during startup', () => {
  system.beforeEvents.startup.fire({
    customCommandRegistry: {
      registerCommand(def, cb) {
        assert.match(def.name, /^na:[a-z]+$/);
        assert.equal(def.cheatsRequired, false);
        commands.set(def.name, { def, cb });
      },
      registerEnum() {},
    },
  });
  assert.deepEqual([...commands.keys()].sort(), [
    'na:clear',
    'na:fullbright',
    'na:hud',
    'na:lagcheck',
    'na:menu',
    'na:tps',
    'na:zoom',
  ]);
  assert.equal(commands.get('na:clear').def.permissionLevel, 1, '/na:clear is for operators');
  assert.equal(commands.get('na:menu').def.permissionLevel, 0);
});

test('world load starts everything and players are welcomed once', async () => {
  world.setDynamicProperty('na:config', '{not json');
  world.afterEvents.worldLoad.fire({});
  assert.equal(config.cleanup.intervalSec, 600, 'corrupt settings fall back to defaults');

  overworld.addPlayer(op);
  overworld.addPlayer(member);
  world.afterEvents.playerSpawn.fire({ player: op, initialSpawn: true });
  world.afterEvents.playerSpawn.fire({ player: member, initialSpawn: true });
  world.afterEvents.playerSpawn.fire({ player: member, initialSpawn: true });
  assert.deepEqual(allKeys(op.messages), ['na.welcome.op']);
  assert.deepEqual(allKeys(member.messages), ['na.welcome']);
  await advance(40);
  assert.equal(getTps(1), 20);
});

test('scheduled cleanup removes old loose items but keeps protected ones', async () => {
  const item = (typeId, extra = {}, loc = { x: 40, y: 64, z: 40 }) =>
    overworld.spawn('minecraft:item', loc, {
      components: {
        'minecraft:item': {
          itemStack: {
            typeId,
            nameTag: extra.nameTag,
            getComponent: (id) =>
              id === 'minecraft:enchantable' ? { getEnchantments: () => (extra.enchanted ? [{}] : []) } : undefined,
          },
        },
      },
    });
  op.messages.length = 0;
  const junk = Array.from({ length: 20 }, () => item('minecraft:rotten_flesh'));
  const named = item('minecraft:stick', { nameTag: 'Lucky stick' });
  const shulker = item('minecraft:red_shulker_box');
  const elytra = item('minecraft:elytra');
  const sword = item('minecraft:iron_sword', { enchanted: true });
  const xp = overworld.spawn('minecraft:xp_orb', { x: 41, y: 64, z: 41 });
  const stuck = overworld.spawn('minecraft:arrow', { x: 42, y: 64, z: 42 });
  const flying = overworld.spawn('minecraft:arrow', { x: 42, y: 70, z: 42 }, { velocity: { x: 1, y: 0, z: 0 } });

  // A player who died 9 minutes before the cleanup: protection (5 min) has expired.
  await advance(60 * 20);
  const oldDeathDrop = item('minecraft:gold_ingot', {}, { x: -500, y: 64, z: -500 });
  world.afterEvents.entityDie.fire({ deadEntity: { typeId: 'minecraft:player', location: { x: -501, y: 64, z: -500 }, dimension: overworld } });

  // Two minutes before the cleanup: another death (protected) and a fresh drop (too young).
  await advance((600 - 60 - 120) * 20);
  const deathDrop = item('minecraft:diamond', {}, { x: 500, y: 64, z: 500 });
  world.afterEvents.entityDie.fire({ deadEntity: { typeId: 'minecraft:player', location: { x: 501, y: 64, z: 500 }, dimension: overworld } });
  await advance(100 * 20);
  const fresh = item('minecraft:cobblestone');
  await advance(20 * 20 + 40);

  const warnings = allKeys(op.messages).filter((k) => k === 'na.cleanup.warn');
  assert.equal(warnings.length, 4, 'warned at 60/30/10/5 s');
  assert.ok(allKeys(op.messages).includes('na.cleanup.done'));
  assert.ok(op.sounds.length > 0, 'countdown ticks are audible');

  assert.ok(junk.every((e) => !e.isValid), 'junk removed');
  assert.ok(!xp.isValid, 'xp orb removed');
  assert.ok(!stuck.isValid, 'stuck arrow removed');
  assert.ok(!oldDeathDrop.isValid, 'death protection expires');
  for (const [name, e] of Object.entries({ named, shulker, elytra, sword, flying, deathDrop, fresh })) {
    assert.ok(e.isValid, `${name} kept`);
  }
});

test('density limiter trims crowded chunks but spares protected mobs', async () => {
  const at = { x: 100, y: 64, z: 100 };
  const chickens = Array.from({ length: 100 }, () => overworld.spawn('minecraft:chicken', at, { families: ['chicken', 'mob'] }));
  const namedChickens = Array.from({ length: 5 }, () =>
    overworld.spawn('minecraft:chicken', at, { families: ['chicken', 'mob'], nameTag: 'Pet' }),
  );
  const tamedWolves = Array.from({ length: 60 }, () =>
    overworld.spawn('minecraft:wolf', at, { families: ['wolf', 'mob'], components: { 'minecraft:is_tamed': {} } }),
  );
  const villagers = Array.from({ length: 80 }, () => overworld.spawn('minecraft:villager_v2', at, { families: ['villager', 'mob'] }));
  const stands = Array.from({ length: 70 }, () =>
    overworld.spawn('minecraft:armor_stand', at, { families: ['armor_stand', 'inanimate', 'mob'] }),
  );
  const otherChunk = Array.from({ length: 30 }, () =>
    overworld.spawn('minecraft:chicken', { x: 200, y: 64, z: 200 }, { families: ['chicken', 'mob'] }),
  );

  await advance(config.scanIntervalSec * 20 + 40);

  const alive = chickens.filter((e) => e.isValid).length + namedChickens.filter((e) => e.isValid).length;
  assert.equal(alive, config.limiter.maxPerTypePerChunk, 'chickens trimmed to the limit');
  assert.ok(namedChickens.every((e) => e.isValid), 'named chickens kept');
  assert.ok(tamedWolves.every((e) => e.isValid), 'tamed wolves kept');
  assert.ok(villagers.every((e) => e.isValid), 'villagers are never limited');
  assert.ok(stands.every((e) => e.isValid), 'armor stands are never limited');
  assert.ok(otherChunk.every((e) => e.isValid), 'a chunk under the limit is untouched');
  assert.equal(stats.topTypes[0][0], 'minecraft:villager_v2');

  op.messages.length = 0;
  member.messages.length = 0;
  await advance(1200);
  assert.ok(allKeys(op.messages).includes('na.limiter.removed'), 'operators get a summary');
  assert.ok(!allKeys(member.messages).includes('na.limiter.removed'), 'other players do not');
});

test('item cap keeps the newest stacks in a flooded chunk', async () => {
  const flood = Array.from({ length: 300 }, () =>
    overworld.spawn('minecraft:item', { x: 300, y: 64, z: 300 }, {
      components: { 'minecraft:item': { itemStack: { typeId: 'minecraft:bone', getComponent: () => undefined } } },
    }),
  );
  await advance(config.scanIntervalSec * 20 + 40);
  assert.equal(flood.filter((e) => e.isValid).length, config.limiter.maxItemsPerChunk);
});

test('lag guard reacts to sustained low TPS, with a cooldown', async () => {
  op.messages.length = 0;
  await advance(20 * 8, 100); // 8 seconds at 10 TPS
  assert.ok(getTps(5) < 11);
  assert.equal(allKeys(op.messages).filter((k) => k === 'na.lag.triggered').length, 1);
  await advance(20 * 8, 100);
  assert.equal(allKeys(op.messages).filter((k) => k === 'na.lag.triggered').length, 1, 'cooldown respected');
  await advance(20 * 6, 50);
  assert.ok(getTps(1) > 19.9, 'recovers');
});

test('a paused game is not mistaken for lag', async () => {
  op.messages.length = 0;
  await advance(1, 60_000);
  await advance(200);
  assert.ok(getTps(10) > 19.5);
});

/**
 * Run a command as a player and let the next tick execute it.
 * @param {string} name
 * @param {any} source
 * @param {...any} args
 */
async function run(name, source, ...args) {
  const result = commands.get(name).cb({ sourceEntity: source, sourceType: 'Entity' }, ...args);
  await advance(2);
  return result;
}

test('/na:tps, /na:lagcheck and /na:hud', async () => {
  member.messages.length = 0;
  const result = await run('na:tps', member);
  assert.equal(result.status, CustomCommandStatus.Success);
  assert.ok(allKeys(member.messages).includes('na.report.tps'));

  const consoleResult = commands.get('na:tps').cb({ sourceType: 'Server' });
  assert.match(consoleResult.message, /^TPS 1s\/10s\/60s: 20\.0/);

  op.messages.length = 0;
  await run('na:lagcheck', op);
  const lag = allKeys(op.messages);
  assert.ok(lag.includes('na.lagcheck.type_row') && lag.includes('na.lagcheck.chunk_row'));

  await run('na:hud', member);
  await advance(10);
  assert.deepEqual(keys(member.actionBar).slice(0, 2), ['na.hud.line1', 'na.hud.line2']);
  assert.ok(keys(member.actionBar).includes('na.dir.s'));
  await run('na:hud', member);
  assert.equal(member.actionBar, ' ');
});

test('fullbright and zoom', async () => {
  await run('na:fullbright', member);
  assert.ok(member.getEffect('night_vision'));
  await advance(20 * 30);
  assert.ok(member.getEffect('night_vision').duration > 200, 'refreshed before it flickers');
  await run('na:fullbright', member);
  assert.equal(member.getEffect('night_vision'), undefined);

  await run('na:zoom', member, 25);
  assert.equal(member.fov, 25);
  await run('na:zoom', member);
  assert.equal(member.fov, undefined);
  assert.ok(member.commands.includes('camera @s fov_clear'));
});

test('personal menu saves options and sneak zoom works', async () => {
  // Main menu: a member sees two buttons; pick "personal", then submit the modal.
  responses.push({ canceled: false, selection: 0 });
  responses.push((form) => {
    assert.equal(form.items.filter((i) => i.type !== 'body').length, 4);
    return { canceled: false, formValues: [false, false, true, 40] };
  });
  shown.length = 0;
  await run('na:menu', member);
  assert.equal(shown[0].form.items.filter((i) => i.type === 'button').length, 2, 'no admin buttons for members');
  const prefs = JSON.parse(member.getDynamicProperty('na:prefs'));
  assert.deepEqual(prefs, { hud: false, fullbright: false, sneakZoom: true, zoomFov: 40 });

  member.isSneaking = true;
  await advance(4);
  assert.equal(member.fov, 40, 'sneaking with an empty hand zooms');
  member.isSneaking = false;
  await advance(4);
  assert.equal(member.fov, undefined);
  member.mainhand = { typeId: 'minecraft:stone' };
  member.isSneaking = true;
  await advance(4);
  assert.equal(member.fov, undefined, 'holding an item does not zoom');
  member.isSneaking = false;
});

test('operators can change and reset settings from the menu', async () => {
  responses.push({ canceled: false, selection: 2 }); // Optimizer settings
  responses.push({ canceled: false, selection: 0 }); // Scheduled cleanup
  responses.push((form) => {
    const controls = form.items.filter((i) => i.type !== 'body');
    assert.equal(controls.length, 10);
    return {
      canceled: false,
      formValues: [true, 15, 120, true, false, true, true, 10, false, 'diamond, minecraft:emerald'],
    };
  });
  shown.length = 0;
  await run('na:menu', op);
  assert.equal(shown[0].form.items.filter((i) => i.type === 'button').length, 6, 'admin buttons for operators');
  assert.equal(config.cleanup.intervalSec, 900);
  assert.equal(config.cleanup.minItemAgeSec, 120);
  assert.equal(config.cleanup.xpOrbs, false);
  assert.equal(config.cleanup.deathProtectSec, 600);
  assert.equal(config.cleanup.announce, false);
  const stored = JSON.parse(world.getDynamicProperty('na:config'));
  assert.equal(stored.cleanup.extraWhitelist, 'diamond, minecraft:emerald');

  // Members cannot reach the operator pages even with a forged selection.
  responses.push({ canceled: false, selection: 5 });
  await run('na:menu', member);
  assert.equal(config.cleanup.intervalSec, 900);

  responses.push({ canceled: false, selection: 5 }); // Restore defaults
  responses.push({ canceled: false, selection: 0 }); // Confirm
  await run('na:menu', op);
  assert.equal(config.cleanup.intervalSec, 600);
  assert.equal(config.cleanup.announce, true);
});

test('/na:clear runs a manual cleanup that ignores item age', async () => {
  const drop = overworld.spawn('minecraft:item', { x: 5, y: 64, z: 5 }, {
    components: { 'minecraft:item': { itemStack: { typeId: 'minecraft:dirt', getComponent: () => undefined } } },
  });
  await run('na:clear', op);
  await advance(20);
  assert.equal(drop.isValid, false);
});

test('invalid settings from storage are clamped on load', async () => {
  const { loadConfig } = await import('../../packs/behavior_pack/scripts/modules/config.js');
  world.setDynamicProperty('na:config', JSON.stringify({ scanIntervalSec: 0, cleanup: { intervalSec: 5 }, lagGuard: { tpsThreshold: 99 } }));
  loadConfig();
  assert.equal(config.scanIntervalSec, 2);
  assert.equal(config.cleanup.intervalSec, 60);
  assert.equal(config.lagGuard.tpsThreshold, 19);
});
