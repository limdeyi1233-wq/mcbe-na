// NA Optimizer — entry point.
// Performance tools for Minecraft Bedrock Edition in the spirit of Java optimization mods:
// entity cleanup and limits (ClearLagg / Lithium-style server load), a TPS monitor (Spark),
// a performance HUD (F3), and OptiFine-style fullbright and zoom.

import { world } from '@minecraft/server';
import { startCleaner } from './modules/cleaner.js';
import { registerCommands } from './modules/commands.js';
import { forgetPrefs, loadConfig } from './modules/config.js';
import { startHud } from './modules/hud.js';
import { msg } from './modules/i18n.js';
import { startLagGuard } from './modules/lagGuard.js';
import { startDeathTracking } from './modules/protect.js';
import { startScanner } from './modules/scanner.js';
import { startTpsMonitor } from './modules/tps.js';
import { isOp, guarded } from './modules/util.js';
import { startVisuals } from './modules/visual.js';

const WELCOMED_KEY = 'na:welcomed';

registerCommands();

world.afterEvents.worldLoad.subscribe(() => {
  guarded('settings', loadConfig);
  guarded('tps monitor', startTpsMonitor);
  guarded('death tracking', startDeathTracking);
  guarded('scanner', startScanner);
  guarded('cleanup', startCleaner);
  guarded('lag guard', startLagGuard);
  guarded('hud', startHud);
  guarded('visuals', startVisuals);

  world.afterEvents.playerLeave.subscribe((ev) => forgetPrefs(ev.playerId));

  // Tell each player once how to open the menu.
  world.afterEvents.playerSpawn.subscribe((ev) => {
    if (!ev.initialSpawn) return;
    const player = ev.player;
    guarded('welcome', () => {
      if (player.getDynamicProperty(WELCOMED_KEY) === true) return;
      player.setDynamicProperty(WELCOMED_KEY, true);
      player.sendMessage(msg(isOp(player) ? 'na.welcome.op' : 'na.welcome'));
    });
  });

  console.log('[NA Optimizer] loaded');
});
