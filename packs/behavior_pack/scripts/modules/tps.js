// Server tick rate monitor, like Spark or the Java `/tick query` command.

import { system } from '@minecraft/server';
import { TickTimer } from '../lib/core.js';

const timer = new TickTimer(1200);

export function startTpsMonitor() {
  system.runInterval(() => timer.tick(Date.now()), 1);
}

/**
 * Ticks per second averaged over the last `seconds` seconds (max 60).
 * @param {number} seconds
 */
export function getTps(seconds) {
  return timer.tps(Math.round(seconds * 20));
}

/**
 * Average milliseconds between ticks over the last `seconds` seconds (50 ms is a healthy server).
 * @param {number} seconds
 */
export function getTickMs(seconds) {
  return timer.avgInterval(Math.round(seconds * 20));
}
