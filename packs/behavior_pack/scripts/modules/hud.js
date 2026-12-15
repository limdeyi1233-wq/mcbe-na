// Performance HUD on the action bar (a light version of the Java F3 screen + Spark TPS).

import { system, world } from '@minecraft/server';
import { facingFromYaw, fixed, shortId, toChunk, tpsColor } from '../lib/core.js';
import { getPrefs } from './config.js';
import { tr } from './i18n.js';
import { stats } from './scanner.js';
import { getTickMs, getTps } from './tps.js';

/** @typedef {import('@minecraft/server').Player} Player */

export function startHud() {
  system.runInterval(() => {
    const players = world.getPlayers();
    if (players.length === 0) return;
    const tps = getTps(1);
    const tpsText = `${tpsColor(tps)}${fixed(tps)}`;
    const tickMs = fixed(getTickMs(1));
    for (const player of players) {
      try {
        if (getPrefs(player).hud) showHud(player, tpsText, tickMs);
      } catch {
        // The player may be leaving or in an unloaded area.
      }
    }
  }, 10);
}

/**
 * @param {Player} player
 * @param {string} tpsText
 * @param {string} tickMs
 */
function showHud(player, tpsText, tickMs) {
  const dimension = player.dimension;
  const ds = stats.dims[dimension.id] ?? { entities: 0, items: 0, xp: 0, arrows: 0 };
  const loc = player.location;
  const bx = Math.floor(loc.x);
  const by = Math.floor(loc.y);
  const bz = Math.floor(loc.z);
  const facing = facingFromYaw(player.getRotation().y);

  let biome = '-';
  let light = '-';
  try {
    biome = shortId(dimension.getBiome(loc).id);
  } catch {
    // Outside the world height or not loaded.
  }
  try {
    const at = { x: bx, y: by, z: bz };
    light = `${dimension.getLightLevel(at)}/${dimension.getSkyLightLevel(at)}`;
  } catch {
    // Outside the world height or not loaded.
  }

  player.onScreenDisplay.setActionBar({
    rawtext: [
      tr('na.hud.line1', tpsText, tickMs, ds.entities, ds.items),
      { text: '\n' },
      tr('na.hud.line2', bx, by, bz, tr(`na.dir.${facing}`), toChunk(loc.x), toChunk(loc.z)),
      { text: '\n' },
      tr('na.hud.line3', biome, light),
    ],
  });
}
