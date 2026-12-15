// In-game menus (/na:menu): personal options for everyone, optimizer settings for operators.

import { ActionFormData, FormCancelationReason, MessageFormData, ModalFormData } from '@minecraft/server-ui';
import { clamp } from '../lib/core.js';
import { cleanerState, resetCleanupTimer, runCleanup } from './cleaner.js';
import { config, getPrefs, resetConfig, saveConfig, setPrefs } from './config.js';
import { msg, tr } from './i18n.js';
import { lagReport, statusReport } from './report.js';
import { requestScan } from './scanner.js';
import { applyFullbright, clearFullbright } from './visual.js';
import { isOp, sleep } from './util.js';

/** @typedef {import('@minecraft/server').Player} Player */

/**
 * Show a form, retrying while the player is busy (for example the chat screen is still closing
 * right after a command was typed).
 * @template {import('@minecraft/server-ui').FormResponse} R
 * @param {Player} player
 * @param {{ show(player: Player): Promise<R> }} form
 * @returns {Promise<R | undefined>}
 */
async function show(player, form) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await form.show(player);
    if (response.cancelationReason !== FormCancelationReason.UserBusy) return response;
    await sleep(5);
  }
  return undefined;
}

/**
 * Round `value` to the nearest slider step inside [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @param {number} step
 */
function sliderValue(value, min, max, step) {
  return clamp(min + Math.round((value - min) / step) * step, min, max);
}

/**
 * Ask a yes/no question.
 * @param {Player} player
 * @param {string} bodyKey
 */
async function confirm(player, bodyKey) {
  const form = new MessageFormData()
    .title(tr('na.menu.title'))
    .body(tr(bodyKey))
    .button1(tr('na.common.confirm'))
    .button2(tr('na.common.cancel'));
  const response = await show(player, form);
  return !!response && !response.canceled && response.selection === 0;
}

/** @param {Player} player */
export async function openMainMenu(player) {
  const op = isOp(player);
  const form = new ActionFormData().title(tr('na.menu.title')).body(tr(op ? 'na.menu.body_op' : 'na.menu.body'));
  /** @type {(() => Promise<void>)[]} */
  const actions = [];
  /**
   * @param {string} key
   * @param {string} icon
   * @param {() => Promise<void>} action
   */
  const add = (key, icon, action) => {
    form.button(tr(key), icon);
    actions.push(action);
  };

  add('na.menu.personal', 'textures/items/spyglass', () => openPersonal(player));
  add('na.menu.status', 'textures/items/clock_item', () => openStatus(player));
  if (op) {
    add('na.menu.settings', 'textures/items/redstone_dust', () => openSettings(player));
    add('na.menu.clean_now', 'textures/items/bucket_lava', () => cleanNow(player));
    add('na.menu.lagcheck', 'textures/items/compass_item', () => openLagCheck(player));
    add('na.menu.reset', 'textures/items/book_writable', () => resetSettings(player));
  }

  const response = await show(player, form);
  if (!response || response.canceled || response.selection === undefined) return;
  await actions[response.selection]?.();
}

/** @param {Player} player */
async function openPersonal(player) {
  const prefs = getPrefs(player);
  const form = new ModalFormData()
    .title(tr('na.personal.title'))
    .toggle(tr('na.personal.hud'), { defaultValue: prefs.hud })
    .toggle(tr('na.personal.fullbright'), { defaultValue: prefs.fullbright })
    .toggle(tr('na.personal.sneak_zoom'), { defaultValue: prefs.sneakZoom })
    .slider(tr('na.personal.zoom_fov'), 10, 70, { defaultValue: sliderValue(prefs.zoomFov, 10, 70, 5), valueStep: 5 })
    .submitButton(tr('na.common.save'));
  const response = await show(player, form);
  if (!response || response.canceled || !response.formValues) return;

  const [hud, fullbright, sneakZoom, zoomFov] = response.formValues;
  const hadFullbright = prefs.fullbright;
  const next = setPrefs(player, {
    hud: hud === true,
    fullbright: fullbright === true,
    sneakZoom: sneakZoom === true,
    zoomFov: Number(zoomFov),
  });
  if (next.fullbright) applyFullbright(player);
  else if (hadFullbright) clearFullbright(player);
  if (!next.hud) player.onScreenDisplay.setActionBar(' ');
  player.sendMessage(msg('na.common.saved'));
}

/** @param {Player} player */
async function openStatus(player) {
  for (;;) {
    const form = new ActionFormData()
      .title(tr('na.menu.status'))
      .body(statusReport())
      .button(tr('na.common.refresh'))
      .button(tr('na.common.back'));
    const response = await show(player, form);
    if (!response || response.canceled) return;
    if (response.selection === 1) return openMainMenu(player);
  }
}

/** @param {Player} player */
async function openSettings(player) {
  if (!isOp(player)) return;
  const form = new ActionFormData()
    .title(tr('na.menu.settings'))
    .body(tr('na.settings.body'))
    .button(tr('na.settings.cleanup.title'), 'textures/items/bucket_lava')
    .button(tr('na.settings.limiter.title'), 'textures/items/egg')
    .button(tr('na.settings.lagguard.title'), 'textures/items/clock_item')
    .button(tr('na.common.back'));
  const response = await show(player, form);
  if (!response || response.canceled) return;
  switch (response.selection) {
    case 0:
      return openCleanupSettings(player);
    case 1:
      return openLimiterSettings(player);
    case 2:
      return openLagGuardSettings(player);
    default:
      return openMainMenu(player);
  }
}

/** @param {Player} player */
async function openCleanupSettings(player) {
  const c = config.cleanup;
  const form = new ModalFormData()
    .title(tr('na.settings.cleanup.title'))
    .toggle(tr('na.settings.cleanup.enabled'), { defaultValue: c.enabled })
    .slider(tr('na.settings.cleanup.interval'), 1, 60, {
      defaultValue: sliderValue(c.intervalSec / 60, 1, 60, 1),
      valueStep: 1,
    })
    .slider(tr('na.settings.cleanup.min_age'), 0, 300, {
      defaultValue: sliderValue(c.minItemAgeSec, 0, 300, 10),
      valueStep: 10,
    })
    .toggle(tr('na.settings.cleanup.items'), { defaultValue: c.items })
    .toggle(tr('na.settings.cleanup.xp'), { defaultValue: c.xpOrbs })
    .toggle(tr('na.settings.cleanup.arrows'), { defaultValue: c.arrows })
    .toggle(tr('na.settings.cleanup.enchanted'), { defaultValue: c.protectEnchanted })
    .slider(tr('na.settings.cleanup.death'), 0, 30, {
      defaultValue: sliderValue(c.deathProtectSec / 60, 0, 30, 1),
      valueStep: 1,
    })
    .toggle(tr('na.settings.cleanup.announce'), { defaultValue: c.announce })
    .textField(tr('na.settings.cleanup.whitelist'), 'minecraft:diamond, minecraft:emerald', {
      defaultValue: c.extraWhitelist,
    })
    .submitButton(tr('na.common.save'));
  const response = await show(player, form);
  if (!response || response.canceled || !response.formValues || !isOp(player)) return;

  const v = response.formValues;
  const oldInterval = c.intervalSec;
  saveConfig({
    ...config,
    cleanup: {
      enabled: v[0] === true,
      intervalSec: Number(v[1]) * 60,
      minItemAgeSec: Number(v[2]),
      items: v[3] === true,
      xpOrbs: v[4] === true,
      arrows: v[5] === true,
      protectEnchanted: v[6] === true,
      deathProtectSec: Number(v[7]) * 60,
      announce: v[8] === true,
      extraWhitelist: String(v[9] ?? ''),
    },
  });
  if (config.cleanup.intervalSec !== oldInterval) resetCleanupTimer();
  player.sendMessage(msg('na.common.saved'));
}

/** @param {Player} player */
async function openLimiterSettings(player) {
  const l = config.limiter;
  const form = new ModalFormData()
    .title(tr('na.settings.limiter.title'))
    .toggle(tr('na.settings.limiter.enabled'), { defaultValue: l.enabled })
    .slider(tr('na.settings.limiter.per_type'), 8, 256, {
      defaultValue: sliderValue(l.maxPerTypePerChunk, 8, 256, 8),
      valueStep: 8,
    })
    .slider(tr('na.settings.limiter.items'), 32, 1024, {
      defaultValue: sliderValue(l.maxItemsPerChunk, 32, 1024, 32),
      valueStep: 32,
    })
    .slider(tr('na.settings.limiter.scan'), 2, 30, {
      defaultValue: sliderValue(config.scanIntervalSec, 2, 30, 1),
      valueStep: 1,
    })
    .toggle(tr('na.settings.limiter.notify'), { defaultValue: l.notifyOps })
    .textField(tr('na.settings.limiter.exclude'), 'minecraft:chicken, minecraft:cow', { defaultValue: l.excludeTypes })
    .submitButton(tr('na.common.save'));
  const response = await show(player, form);
  if (!response || response.canceled || !response.formValues || !isOp(player)) return;

  const v = response.formValues;
  saveConfig({
    ...config,
    scanIntervalSec: Number(v[3]),
    limiter: {
      enabled: v[0] === true,
      maxPerTypePerChunk: Number(v[1]),
      maxItemsPerChunk: Number(v[2]),
      notifyOps: v[4] === true,
      excludeTypes: String(v[5] ?? ''),
    },
  });
  player.sendMessage(msg('na.common.saved'));
}

/** @param {Player} player */
async function openLagGuardSettings(player) {
  const g = config.lagGuard;
  const form = new ModalFormData()
    .title(tr('na.settings.lagguard.title'))
    .toggle(tr('na.settings.lagguard.enabled'), { defaultValue: g.enabled })
    .slider(tr('na.settings.lagguard.threshold'), 5, 19, {
      defaultValue: sliderValue(g.tpsThreshold, 5, 19, 1),
      valueStep: 1,
    })
    .slider(tr('na.settings.lagguard.cooldown'), 30, 600, {
      defaultValue: sliderValue(g.cooldownSec, 30, 600, 30),
      valueStep: 30,
    })
    .submitButton(tr('na.common.save'));
  const response = await show(player, form);
  if (!response || response.canceled || !response.formValues || !isOp(player)) return;

  const v = response.formValues;
  saveConfig({
    ...config,
    lagGuard: { enabled: v[0] === true, tpsThreshold: Number(v[1]), cooldownSec: Number(v[2]) },
  });
  player.sendMessage(msg('na.common.saved'));
}

/** @param {Player} player */
async function cleanNow(player) {
  if (!(await confirm(player, 'na.clean.confirm')) || !isOp(player)) return;
  if (cleanerState.running || !runCleanup('manual')) player.sendMessage(msg('na.clean.busy'));
}

/** @param {Player} player */
async function openLagCheck(player) {
  for (;;) {
    const form = new ActionFormData()
      .title(tr('na.menu.lagcheck'))
      .body(lagReport())
      .button(tr('na.common.refresh'))
      .button(tr('na.common.back'));
    const response = await show(player, form);
    if (!response || response.canceled) return;
    if (response.selection === 1) return openMainMenu(player);
    requestScan(false);
    await sleep(40);
  }
}

/** @param {Player} player */
async function resetSettings(player) {
  if (!(await confirm(player, 'na.reset.confirm')) || !isOp(player)) return;
  resetConfig();
  resetCleanupTimer();
  player.sendMessage(msg('na.reset.done'));
}
