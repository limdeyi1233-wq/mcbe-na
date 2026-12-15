// Slash commands: /na:menu, /na:tps, /na:hud, /na:fullbright, /na:zoom, /na:clear, /na:lagcheck.

import {
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandStatus,
  Player,
  system,
} from '@minecraft/server';
import { fixed, shortId } from '../lib/core.js';
import { runCleanup } from './cleaner.js';
import { getPrefs, setPrefs } from './config.js';
import { msg, onOff, raw, PREFIX } from './i18n.js';
import { openMainMenu } from './menu.js';
import { lagReport, statusReport } from './report.js';
import { stats } from './scanner.js';
import { getTps } from './tps.js';
import { applyFullbright, clearFullbright, toggleZoom } from './visual.js';
import { guarded } from './util.js';

/** @typedef {import('@minecraft/server').CustomCommandResult} CustomCommandResult */
/** @typedef {import('@minecraft/server').CustomCommandOrigin} CustomCommandOrigin */

/** @type {CustomCommandResult} */
const OK = { status: CustomCommandStatus.Success };

/** @type {CustomCommandResult} */
const PLAYERS_ONLY = { status: CustomCommandStatus.Failure, message: 'This command can only be used by a player.' };

/**
 * The player who ran a command, if any.
 * @param {CustomCommandOrigin} origin
 */
function playerOf(origin) {
  if (origin.sourceEntity instanceof Player) return origin.sourceEntity;
  if (origin.initiator instanceof Player) return origin.initiator;
  return undefined;
}

/**
 * Run `fn` for the player on the next tick (command callbacks may not change the world).
 * @param {CustomCommandOrigin} origin
 * @param {string} label
 * @param {(player: Player) => void} fn
 * @returns {CustomCommandResult}
 */
function forPlayer(origin, label, fn) {
  const player = playerOf(origin);
  if (!player) return PLAYERS_ONLY;
  system.run(() => guarded(label, () => fn(player)));
  return OK;
}

/** Plain-text TPS summary for the server console. */
function consoleTps() {
  return `TPS 1s/10s/60s: ${fixed(getTps(1))} / ${fixed(getTps(10))} / ${fixed(getTps(60))}`;
}

export function registerCommands() {
  system.beforeEvents.startup.subscribe((ev) => {
    const registry = ev.customCommandRegistry;

    /**
     * @param {string} name
     * @param {string} description
     * @param {CommandPermissionLevel} permissionLevel
     * @param {(origin: CustomCommandOrigin, ...args: any[]) => CustomCommandResult | undefined} callback
     * @param {import('@minecraft/server').CustomCommandParameter[]} [optionalParameters]
     */
    const define = (name, description, permissionLevel, callback, optionalParameters) => {
      try {
        registry.registerCommand(
          {
            name: `na:${name}`,
            description,
            permissionLevel,
            cheatsRequired: false,
            ...(optionalParameters ? { optionalParameters } : {}),
          },
          callback,
        );
      } catch (err) {
        console.warn(`[NA Optimizer] could not register /na:${name}: ${err}`);
      }
    };

    define('menu', 'NA Optimizer: open the menu / 打开优化菜单', CommandPermissionLevel.Any, (origin) =>
      forPlayer(origin, 'menu', (player) => {
        openMainMenu(player).catch((err) => console.warn(`[NA Optimizer] menu: ${err}`));
      }),
    );

    define('tps', 'NA Optimizer: server TPS and entity status / 查看 TPS 与实体状态', CommandPermissionLevel.Any, (origin) => {
      if (!playerOf(origin)) return { status: CustomCommandStatus.Success, message: consoleTps() };
      return forPlayer(origin, 'tps', (player) => player.sendMessage(raw(PREFIX, statusReport())));
    });

    define('hud', 'NA Optimizer: toggle the performance HUD / 开关性能 HUD', CommandPermissionLevel.Any, (origin) =>
      forPlayer(origin, 'hud', (player) => {
        const prefs = setPrefs(player, { hud: !getPrefs(player).hud });
        if (!prefs.hud) player.onScreenDisplay.setActionBar(' ');
        player.sendMessage(msg('na.cmd.hud', onOff(prefs.hud)));
      }),
    );

    define('fullbright', 'NA Optimizer: toggle fullbright / 开关夜视高亮', CommandPermissionLevel.Any, (origin) =>
      forPlayer(origin, 'fullbright', (player) => {
        const prefs = setPrefs(player, { fullbright: !getPrefs(player).fullbright });
        if (prefs.fullbright) applyFullbright(player);
        else clearFullbright(player);
        player.sendMessage(msg('na.cmd.fullbright', onOff(prefs.fullbright)));
      }),
    );

    define(
      'zoom',
      'NA Optimizer: toggle zoom, optional FOV 10-70 / 开关缩放，可指定视野',
      CommandPermissionLevel.Any,
      (origin, fov) =>
        forPlayer(origin, 'zoom', (player) => {
          if (typeof fov === 'number') setPrefs(player, { zoomFov: fov });
          const on = toggleZoom(player);
          player.sendMessage(msg('na.cmd.zoom', onOff(on), getPrefs(player).zoomFov));
        }),
      [{ name: 'fov', type: CustomCommandParamType.Integer }],
    );

    define('clear', 'NA Optimizer: clean dropped items now / 立即清理掉落物', CommandPermissionLevel.GameDirectors, (origin) => {
      const player = playerOf(origin);
      system.run(() =>
        guarded('clear', () => {
          if (!runCleanup('manual') && player) player.sendMessage(msg('na.clean.busy'));
        }),
      );
      return OK;
    });

    define('lagcheck', 'NA Optimizer: find lag sources / 分析卡顿来源', CommandPermissionLevel.GameDirectors, (origin) => {
      if (!playerOf(origin)) {
        const types = stats.topTypes.map(([type, n]) => `${shortId(type)}=${n}`).join(', ');
        const chunks = stats.hotChunks
          .map((c) => `${shortId(c.dim)} (${c.cx * 16 + 8}, ${c.cz * 16 + 8}) x${c.count}`)
          .join('; ');
        return { status: CustomCommandStatus.Success, message: `${consoleTps()}\nTop types: ${types}\nBusiest chunks: ${chunks}` };
      }
      return forPlayer(origin, 'lagcheck', (player) => player.sendMessage(raw(PREFIX, lagReport())));
    });
  });
}
