// Text reports shared by the menu and the commands.

import { system } from '@minecraft/server';
import { fixed, shortId, tpsColor } from '../lib/core.js';
import { cleanerState } from './cleaner.js';
import { config } from './config.js';
import { lines, tr } from './i18n.js';
import { lagGuardState } from './lagGuard.js';
import { stats } from './scanner.js';
import { getTickMs, getTps } from './tps.js';
import { DIMENSIONS } from './util.js';

/** @typedef {import('@minecraft/server').RawMessage} RawMessage */

/**
 * @param {number} tps
 */
function coloredTps(tps) {
  return `${tpsColor(tps)}${fixed(tps)}§r`;
}

/** @returns {RawMessage} */
export function tpsLine() {
  return tr('na.report.tps', coloredTps(getTps(1)), coloredTps(getTps(10)), coloredTps(getTps(60)), fixed(getTickMs(10)));
}

/** Seconds since the last scan, or '-'. */
function scanAge() {
  return stats.lastScanTick < 0 ? '-' : String(Math.round((system.currentTick - stats.lastScanTick) / 20));
}

/** Server status: TPS, entities per dimension, cleanup and lag guard state. @returns {RawMessage} */
export function statusReport() {
  /** @type {RawMessage[]} */
  const out = [tr('na.report.header'), tpsLine()];
  for (const dimId of DIMENSIONS) {
    const ds = stats.dims[dimId];
    if (!ds) continue;
    out.push(tr('na.report.dim', tr(`na.dim.${shortId(dimId)}`), ds.entities, ds.items, ds.xp, ds.arrows));
  }
  out.push(tr('na.report.scan', scanAge(), config.scanIntervalSec));
  if (config.cleanup.enabled) out.push(tr('na.report.next_cleanup', cleanerState.secondsLeft));
  else out.push(tr('na.report.cleanup_off'));
  const last = cleanerState.last;
  if (last) {
    const ago = Math.round((system.currentTick - last.tick) / 20);
    out.push(tr('na.report.last_cleanup', ago, last.items, last.xp, last.arrows));
  }
  out.push(tr('na.report.limiter', stats.limiterRemoved));
  out.push(tr('na.report.lagguard', lagGuardState.triggers));
  return lines(out);
}

/** Lag sources: most common entity types and the busiest chunks. @returns {RawMessage} */
export function lagReport() {
  /** @type {RawMessage[]} */
  const out = [tr('na.lagcheck.header'), tpsLine(), tr('na.lagcheck.types')];
  if (stats.topTypes.length === 0) out.push(tr('na.lagcheck.none'));
  stats.topTypes.forEach(([type, count], i) => out.push(tr('na.lagcheck.type_row', i + 1, shortId(type), count)));
  out.push(tr('na.lagcheck.chunks'));
  if (stats.hotChunks.length === 0) out.push(tr('na.lagcheck.none'));
  stats.hotChunks.forEach((c, i) =>
    out.push(tr('na.lagcheck.chunk_row', i + 1, tr(`na.dim.${shortId(c.dim)}`), c.cx * 16 + 8, c.cz * 16 + 8, c.count)),
  );
  out.push(tr('na.report.scan', scanAge(), config.scanIntervalSec));
  return lines(out);
}
