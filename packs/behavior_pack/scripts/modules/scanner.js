// Periodic entity scan. It gathers statistics (for the HUD and lag reports), records how long
// dropped items have existed, and enforces per-chunk entity limits — the work is spread over
// several ticks with system.runJob so the scan itself never causes a lag spike.

import { system, world } from '@minecraft/server';
import { chunkKey, parseChunkKey, shortId, topEntries } from '../lib/core.js';
import { config, getMobExcludes } from './config.js';
import { msg } from './i18n.js';
import { isProtectedItem, isProtectedMob } from './protect.js';
import { DIMENSIONS, notifyOps } from './util.js';

/** @typedef {import('@minecraft/server').Entity} Entity */
/** @typedef {{entities: number, items: number, xp: number, arrows: number}} DimStats */

/** Entity types whose age is tracked for cleanup. */
export const AGED_TYPES = new Set(['minecraft:item', 'minecraft:xp_orb', 'minecraft:arrow']);

/** Entity id -> tick at which a scan first saw it. */
export const firstSeen = new Map();

export const stats = {
  /** Tick of the last finished scan, -1 before the first one. */
  lastScanTick: -1,
  /** @type {Record<string, DimStats>} */
  dims: {},
  /** Most common entity types in loaded chunks. @type {[string, number][]} */
  topTypes: [],
  /** Chunks with the most entities. @type {{dim: string, cx: number, cz: number, count: number}[]} */
  hotChunks: [],
  /** Entities removed by the density limiter since the world loaded. */
  limiterRemoved: 0,
};

let scanning = false;
let ticksSinceScan = 0;

/** Removals waiting to be reported to operators: type -> count. */
const pendingReport = new Map();

export function startScanner() {
  system.runInterval(() => {
    ticksSinceScan += 20;
    if (ticksSinceScan >= config.scanIntervalSec * 20) requestScan(false);
  }, 20);

  // Report limiter removals to operators at most once a minute.
  system.runInterval(() => {
    if (pendingReport.size === 0) return;
    const total = [...pendingReport.values()].reduce((a, b) => a + b, 0);
    const detail = topEntries(pendingReport, 3)
      .map(([type, n]) => `${shortId(type)}×${n}`)
      .join(', ');
    pendingReport.clear();
    if (config.limiter.notifyOps) notifyOps(msg('na.limiter.removed', total, detail));
  }, 1200);
}

/**
 * Start a scan unless one is running.
 * @param {boolean} emergency halve the limits (used by the lag guard)
 * @returns {boolean} whether a scan was started
 */
export function requestScan(emergency) {
  if (scanning) return false;
  scanning = true;
  ticksSinceScan = 0;
  system.runJob(scanJob(emergency));
  return true;
}

/**
 * @param {Map<string, number>} map
 * @param {string} key
 * @param {number} [by]
 */
function bump(map, key, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

/**
 * @param {boolean} emergency
 * @returns {Generator<void, void, void>}
 */
function* scanJob(emergency) {
  try {
    const now = system.currentTick;
    const lim = config.limiter;
    const factor = emergency ? 0.5 : 1;
    const maxPerType = Math.max(4, Math.floor(lim.maxPerTypePerChunk * factor));
    const maxItems = Math.max(8, Math.floor(lim.maxItemsPerChunk * factor));

    /** @type {Set<string>} */
    const seen = new Set();
    /** @type {Map<string, number>} */
    const typeCounts = new Map();
    /** @type {{dim: string, key: string, count: number}[]} */
    const chunkCounts = [];
    /** @type {Record<string, DimStats>} */
    const dims = {};

    for (const dimId of DIMENSIONS) {
      let dimension;
      /** @type {Entity[]} */
      let all;
      try {
        dimension = world.getDimension(dimId);
        all = dimension.getEntities({ excludeTypes: ['minecraft:player'] });
      } catch {
        continue;
      }
      yield;

      /** @type {DimStats} */
      const ds = { entities: 0, items: 0, xp: 0, arrows: 0 };
      /** @type {Map<string, number>} */
      const perChunk = new Map();
      /** @type {Map<string, Entity[]>} */
      const itemsPerChunk = new Map();

      for (let i = 0; i < all.length; i++) {
        if ((i & 127) === 127) yield;
        const entity = all[i];
        let type;
        let key;
        try {
          if (!entity.isValid) continue;
          type = entity.typeId;
          key = chunkKey(entity.location);
        } catch {
          continue;
        }
        ds.entities++;
        bump(typeCounts, type);
        bump(perChunk, key);
        if (!AGED_TYPES.has(type)) continue;

        const id = entity.id;
        seen.add(id);
        if (!firstSeen.has(id)) firstSeen.set(id, now);
        if (type === 'minecraft:item') {
          ds.items++;
          const list = itemsPerChunk.get(key);
          if (list) list.push(entity);
          else itemsPerChunk.set(key, [entity]);
        } else if (type === 'minecraft:xp_orb') {
          ds.xp++;
        } else {
          ds.arrows++;
        }
      }

      if (lim.enabled) {
        // Too many item stacks in one chunk: remove the oldest unprotected ones.
        for (const list of itemsPerChunk.values()) {
          if (list.length <= maxItems) continue;
          list.sort((a, b) => (firstSeen.get(a.id) ?? now) - (firstSeen.get(b.id) ?? now));
          let excess = list.length - maxItems;
          for (let i = 0; i < list.length && excess > 0; i++) {
            if ((i & 31) === 31) yield;
            const entity = list[i];
            try {
              if (!entity.isValid || isProtectedItem(entity)) continue;
              entity.remove();
              excess--;
              ds.items--;
              ds.entities--;
              bump(pendingReport, 'minecraft:item');
              stats.limiterRemoved++;
            } catch {
              // Already gone.
            }
          }
        }

        // Too many mobs of one type in one chunk: remove the unprotected excess.
        /** @type {Entity[]} */
        let mobs = [];
        try {
          mobs = dimension.getEntities({
            families: ['mob'],
            excludeFamilies: ['inanimate'],
            excludeTypes: getMobExcludes(),
          });
        } catch {
          mobs = [];
        }
        yield;
        /** @type {Map<string, Entity[]>} */
        const groups = new Map();
        for (let i = 0; i < mobs.length; i++) {
          if ((i & 127) === 127) yield;
          const entity = mobs[i];
          try {
            if (!entity.isValid) continue;
            const key = `${chunkKey(entity.location)}|${entity.typeId}`;
            const list = groups.get(key);
            if (list) list.push(entity);
            else groups.set(key, [entity]);
          } catch {
            // Already gone.
          }
        }
        for (const list of groups.values()) {
          if (list.length <= maxPerType) continue;
          let excess = list.length - maxPerType;
          for (let i = 0; i < list.length && excess > 0; i++) {
            if ((i & 15) === 15) yield;
            const entity = list[i];
            try {
              if (!entity.isValid || isProtectedMob(entity)) continue;
              const type = entity.typeId;
              entity.remove();
              excess--;
              ds.entities--;
              bump(pendingReport, type);
              bump(typeCounts, type, -1);
              stats.limiterRemoved++;
            } catch {
              // Already gone.
            }
          }
        }
      }

      for (const [key, count] of perChunk) chunkCounts.push({ dim: dimId, key, count });
      dims[dimId] = ds;
      yield;
    }

    // Forget entities that were not seen (despawned, picked up or unloaded).
    for (const id of firstSeen.keys()) {
      if (!seen.has(id)) firstSeen.delete(id);
    }

    chunkCounts.sort((a, b) => b.count - a.count);
    stats.dims = dims;
    stats.topTypes = topEntries(typeCounts, 10);
    stats.hotChunks = chunkCounts.slice(0, 8).map(({ dim, key, count }) => ({ dim, ...parseChunkKey(key), count }));
    stats.lastScanTick = system.currentTick;
  } catch (err) {
    console.warn(`[NA Optimizer] entity scan failed: ${err}`);
  } finally {
    scanning = false;
  }
}
