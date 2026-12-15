// Scheduled cleanup of dropped items, XP orbs and stuck arrows, with countdown warnings
// (in the spirit of ClearLagg), but age-aware and with protection rules.

import { system, world } from '@minecraft/server';
import { config } from './config.js';
import { msg } from './i18n.js';
import { isProtectedItem, isStuckArrow } from './protect.js';
import { firstSeen, stats } from './scanner.js';
import { DIMENSIONS, notifyOps } from './util.js';

/** Seconds before a scheduled cleanup at which a chat warning is broadcast. */
const WARN_AT = [60, 30, 10, 5];
/** Seconds before a scheduled cleanup at which a tick sound plays. */
const TICK_AT = [3, 2, 1];

/** @typedef {'scheduled' | 'manual' | 'lag'} CleanupReason */
/** @typedef {{items: number, xp: number, arrows: number}} CleanupResult */

export const cleanerState = {
  /** Seconds until the next scheduled cleanup. */
  secondsLeft: 600,
  running: false,
  /** @type {(CleanupResult & {tick: number, reason: CleanupReason}) | undefined} */
  last: undefined,
};

export function startCleaner() {
  cleanerState.secondsLeft = config.cleanup.intervalSec;
  system.runInterval(() => {
    const c = config.cleanup;
    if (!c.enabled) {
      cleanerState.secondsLeft = c.intervalSec;
      return;
    }
    if (cleanerState.secondsLeft > c.intervalSec) cleanerState.secondsLeft = c.intervalSec;
    cleanerState.secondsLeft--;
    const left = cleanerState.secondsLeft;
    // Stay quiet when the last scan found nothing to clean.
    if (left > 0 && c.announce && looseEntityCount() > 0) {
      if (WARN_AT.includes(left)) world.sendMessage(msg('na.cleanup.warn', left));
      if (TICK_AT.includes(left)) {
        for (const player of world.getPlayers()) player.playSound('note.hat', { pitch: 1.5, volume: 0.6 });
      }
    }
    if (left <= 0) {
      cleanerState.secondsLeft = c.intervalSec;
      runCleanup('scheduled');
    }
  }, 20);
}

/** Dropped items, XP orbs and arrows seen by the last scan in all dimensions. */
function looseEntityCount() {
  let n = 0;
  for (const ds of Object.values(stats.dims)) n += ds.items + ds.xp + ds.arrows;
  return n;
}

/** Restart the countdown (after the interval was changed). */
export function resetCleanupTimer() {
  cleanerState.secondsLeft = config.cleanup.intervalSec;
}

/**
 * Start a cleanup unless one is running.
 * @param {CleanupReason} reason
 * @param {(result: CleanupResult) => void} [onDone]
 * @returns {boolean} whether a cleanup was started
 */
export function runCleanup(reason, onDone) {
  if (cleanerState.running) return false;
  cleanerState.running = true;
  system.runJob(cleanupJob(reason, onDone));
  return true;
}

/**
 * @param {CleanupReason} reason
 * @param {((result: CleanupResult) => void) | undefined} onDone
 * @returns {Generator<void, void, void>}
 */
function* cleanupJob(reason, onDone) {
  /** @type {CleanupResult} */
  const result = { items: 0, xp: 0, arrows: 0 };
  try {
    const c = config.cleanup;
    const now = system.currentTick;
    // Scheduled runs respect the minimum age; manual and lag-triggered runs do not.
    const minAge = reason === 'scheduled' ? c.minItemAgeSec * 20 : 0;
    /** @type {[string, keyof CleanupResult][]} */
    const targets = [];
    if (c.items) targets.push(['minecraft:item', 'items']);
    if (c.xpOrbs) targets.push(['minecraft:xp_orb', 'xp']);
    if (c.arrows) targets.push(['minecraft:arrow', 'arrows']);

    for (const dimId of DIMENSIONS) {
      for (const [type, field] of targets) {
        /** @type {import('@minecraft/server').Entity[]} */
        let list;
        try {
          list = world.getDimension(dimId).getEntities({ type });
        } catch {
          continue;
        }
        yield;
        for (let i = 0; i < list.length; i++) {
          if ((i & 31) === 31) yield;
          const entity = list[i];
          try {
            if (!entity.isValid) continue;
            if (minAge > 0) {
              const seenAt = firstSeen.get(entity.id);
              if (seenAt === undefined || now - seenAt < minAge) continue;
            }
            if (field === 'items' && isProtectedItem(entity)) continue;
            if (field === 'arrows' && !isStuckArrow(entity)) continue;
            entity.remove();
            result[field]++;
          } catch {
            // Already gone.
          }
        }
      }
    }
  } catch (err) {
    console.warn(`[NA Optimizer] cleanup failed: ${err}`);
  } finally {
    cleanerState.running = false;
    cleanerState.last = { ...result, tick: system.currentTick, reason };
    const done = msg('na.cleanup.done', result.items, result.xp, result.arrows);
    const removed = result.items + result.xp + result.arrows;
    // Everyone hears about a scheduled cleanup that removed something; operators always hear
    // about manual and lag-triggered runs.
    if (config.cleanup.announce && reason === 'scheduled') {
      if (removed > 0) world.sendMessage(done);
    } else if (reason !== 'scheduled' || removed > 0) {
      notifyOps(done);
    }
    if (onDone) onDone(result);
  }
}
