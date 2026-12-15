// Automatic response to sustained low TPS: an immediate cleanup plus a stricter limiter pass.

import { system } from '@minecraft/server';
import { fixed } from '../lib/core.js';
import { cleanerState, runCleanup } from './cleaner.js';
import { config } from './config.js';
import { msg } from './i18n.js';
import { requestScan } from './scanner.js';
import { getTps } from './tps.js';
import { notifyOps } from './util.js';

/** Consecutive low checks (2 s apart) needed before acting. */
const STRIKES_NEEDED = 3;

export const lagGuardState = {
  strikes: 0,
  /** Tick before which the guard will not act again. */
  cooldownUntil: 0,
  triggers: 0,
};

export function startLagGuard() {
  system.runInterval(() => {
    const g = config.lagGuard;
    if (!g.enabled) {
      lagGuardState.strikes = 0;
      return;
    }
    const tps = getTps(5);
    lagGuardState.strikes = tps < g.tpsThreshold ? lagGuardState.strikes + 1 : 0;
    if (lagGuardState.strikes < STRIKES_NEEDED) return;
    if (system.currentTick < lagGuardState.cooldownUntil || cleanerState.running) return;

    lagGuardState.strikes = 0;
    lagGuardState.cooldownUntil = system.currentTick + g.cooldownSec * 20;
    lagGuardState.triggers++;
    notifyOps(msg('na.lag.triggered', fixed(tps), g.tpsThreshold));
    runCleanup('lag');
    requestScan(true);
  }, 40);
}
