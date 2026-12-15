// Rules that decide which entities the optimizer must never remove.

import { system, world } from '@minecraft/server';
import { config, getItemWhitelist } from './config.js';

/** @typedef {import('@minecraft/server').Entity} Entity */

/** @type {{dim: string, x: number, y: number, z: number, until: number}[]} */
const deathSpots = [];
const DEATH_RADIUS_SQ = 12 * 12;

export function startDeathTracking() {
  world.afterEvents.entityDie.subscribe(
    (ev) => {
      const seconds = config.cleanup.deathProtectSec;
      if (seconds <= 0) return;
      try {
        const { x, y, z } = ev.deadEntity.location;
        deathSpots.push({ dim: ev.deadEntity.dimension.id, x, y, z, until: system.currentTick + seconds * 20 });
        if (deathSpots.length > 64) deathSpots.shift();
      } catch {
        // The entity may already be gone.
      }
    },
    { entityTypes: ['minecraft:player'] },
  );
}

/**
 * Whether a location is close to a recent player death.
 * @param {string} dim
 * @param {import('@minecraft/server').Vector3} loc
 */
export function isNearDeathSpot(dim, loc) {
  const now = system.currentTick;
  for (let i = deathSpots.length - 1; i >= 0; i--) {
    const spot = deathSpots[i];
    if (spot.until < now) {
      deathSpots.splice(i, 1);
      continue;
    }
    if (spot.dim !== dim) continue;
    const dx = spot.x - loc.x;
    const dy = spot.y - loc.y;
    const dz = spot.z - loc.z;
    if (dx * dx + dy * dy + dz * dz <= DEATH_RADIUS_SQ) return true;
  }
  return false;
}

/**
 * Dropped items that cleanup keeps: renamed, whitelisted, shulker boxes, netherite gear,
 * enchanted items (optional) and anything near a recent player death.
 * @param {Entity} entity a `minecraft:item` entity
 */
export function isProtectedItem(entity) {
  const stack = entity.getComponent('minecraft:item')?.itemStack;
  if (!stack) return false;
  const id = stack.typeId;
  if (stack.nameTag) return true;
  if (getItemWhitelist().has(id)) return true;
  if (id.includes('shulker_box') || id.includes('netherite')) return true;
  if (config.cleanup.protectEnchanted) {
    if (id === 'minecraft:enchanted_book') return true;
    try {
      const enchantable = stack.getComponent('minecraft:enchantable');
      if (enchantable && enchantable.getEnchantments().length > 0) return true;
    } catch {
      // Items without enchantment support.
    }
  }
  return isNearDeathSpot(entity.dimension.id, entity.location);
}

/**
 * Mobs the density limiter keeps: named, tamed, leashed, riding or being ridden.
 * @param {Entity} entity
 */
export function isProtectedMob(entity) {
  if (entity.nameTag) return true;
  if (entity.getComponent('minecraft:is_tamed')) return true;
  if (entity.getComponent('minecraft:leashable')?.isLeashed) return true;
  if (entity.getComponent('minecraft:riding')) return true;
  const rideable = entity.getComponent('minecraft:rideable');
  if (rideable && rideable.getRiders().length > 0) return true;
  return false;
}

/**
 * An arrow that has stopped moving (stuck in a block).
 * @param {Entity} entity
 */
export function isStuckArrow(entity) {
  const v = entity.getVelocity();
  return v.x * v.x + v.y * v.y + v.z * v.z < 1e-4;
}
