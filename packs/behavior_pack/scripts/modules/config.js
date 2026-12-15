// World settings (shared, edited by operators) and per-player preferences, stored as
// dynamic properties so they survive restarts and travel with the world.

import { world } from '@minecraft/server';
import { parseIdList, sanitize } from '../lib/core.js';

const WORLD_KEY = 'na:config';
const PLAYER_KEY = 'na:prefs';

export function makeDefaultConfig() {
  return {
    /** Seconds between entity scans (statistics, item ages and the density limiter). */
    scanIntervalSec: 5,
    cleanup: {
      enabled: true,
      /** Seconds between scheduled cleanups. */
      intervalSec: 600,
      /** Dropped items, XP orbs and arrows younger than this are never cleaned on schedule. */
      minItemAgeSec: 60,
      items: true,
      xpOrbs: true,
      arrows: true,
      /** Keep enchanted items (tools, armour, books). */
      protectEnchanted: true,
      /** Keep items near where a player died for this many seconds. */
      deathProtectSec: 300,
      /** Broadcast countdown warnings and results to everyone. */
      announce: true,
      /** Extra item ids that are never cleaned, comma separated. */
      extraWhitelist: '',
    },
    limiter: {
      enabled: true,
      /** Maximum mobs of one type in one chunk column before the excess is removed. */
      maxPerTypePerChunk: 48,
      /** Maximum dropped item stacks in one chunk column before the oldest are removed. */
      maxItemsPerChunk: 192,
      /** Extra entity ids the limiter never touches, comma separated. */
      excludeTypes: '',
      notifyOps: true,
    },
    lagGuard: {
      enabled: true,
      /** Act when TPS stays under this value. */
      tpsThreshold: 15,
      /** Seconds to wait before acting again. */
      cooldownSec: 120,
    },
  };
}

/** @typedef {ReturnType<typeof makeDefaultConfig>} NaConfig */

export const CONFIG_BOUNDS = {
  scanIntervalSec: [2, 60],
  cleanup: { intervalSec: [60, 7200], minItemAgeSec: [0, 600], deathProtectSec: [0, 3600] },
  limiter: { maxPerTypePerChunk: [8, 512], maxItemsPerChunk: [16, 2048] },
  lagGuard: { tpsThreshold: [5, 19], cooldownSec: [30, 3600] },
};

/** Live settings. Modules read from this object; it is updated in place. */
export const config = makeDefaultConfig();

/** Item ids that are never removed by cleanup (in addition to shulker boxes and netherite). */
const BUILTIN_ITEM_WHITELIST = [
  'minecraft:elytra',
  'minecraft:totem_of_undying',
  'minecraft:nether_star',
  'minecraft:dragon_egg',
  'minecraft:beacon',
  'minecraft:heavy_core',
  'minecraft:mace',
  'minecraft:trident',
  'minecraft:enchanted_golden_apple',
  'minecraft:conduit',
  'minecraft:heart_of_the_sea',
  'minecraft:sniffer_egg',
  'minecraft:dragon_breath',
  'minecraft:end_crystal',
];

/** Entity ids that the density limiter never removes. */
const BUILTIN_MOB_EXCLUDES = [
  'minecraft:player',
  'minecraft:villager',
  'minecraft:villager_v2',
  'minecraft:wandering_trader',
  'minecraft:ender_dragon',
  'minecraft:wither',
  'minecraft:elder_guardian',
  'minecraft:warden',
  'minecraft:armor_stand',
  'minecraft:npc',
  'minecraft:allay',
  'minecraft:sniffer',
];

let itemWhitelist = new Set(BUILTIN_ITEM_WHITELIST);
let mobExcludes = [...BUILTIN_MOB_EXCLUDES];

function rebuildLists() {
  itemWhitelist = new Set([...BUILTIN_ITEM_WHITELIST, ...parseIdList(config.cleanup.extraWhitelist)]);
  mobExcludes = [...new Set([...BUILTIN_MOB_EXCLUDES, ...parseIdList(config.limiter.excludeTypes)])];
}

/** Item ids that cleanup always keeps. */
export function getItemWhitelist() {
  return itemWhitelist;
}

/** Entity ids that the limiter always skips. */
export function getMobExcludes() {
  return mobExcludes;
}

/**
 * Replace the live settings with a sanitized copy of `input`.
 * @param {any} input
 */
function applyConfig(input) {
  const clean = sanitize(makeDefaultConfig(), input, CONFIG_BOUNDS);
  config.scanIntervalSec = clean.scanIntervalSec;
  Object.assign(config.cleanup, clean.cleanup);
  Object.assign(config.limiter, clean.limiter);
  Object.assign(config.lagGuard, clean.lagGuard);
  rebuildLists();
}

/** Load settings from the world. Call once the world has loaded. */
export function loadConfig() {
  let parsed = {};
  try {
    const stored = world.getDynamicProperty(WORLD_KEY);
    if (typeof stored === 'string') parsed = JSON.parse(stored);
  } catch (err) {
    console.warn(`[NA Optimizer] Stored settings were unreadable and have been reset: ${err}`);
  }
  applyConfig(parsed);
}

/**
 * Validate, apply and store new settings.
 * @param {any} next
 */
export function saveConfig(next = config) {
  applyConfig(JSON.parse(JSON.stringify(next)));
  world.setDynamicProperty(WORLD_KEY, JSON.stringify(config));
}

/** Restore defaults and store them. */
export function resetConfig() {
  saveConfig(makeDefaultConfig());
}

export function makeDefaultPrefs() {
  return {
    /** Performance HUD on the action bar. */
    hud: false,
    /** Permanent hidden night vision. */
    fullbright: false,
    /** Zoom while sneaking with an empty hand. */
    sneakZoom: false,
    /** Field of view while zoomed. */
    zoomFov: 30,
  };
}

/** @typedef {ReturnType<typeof makeDefaultPrefs>} NaPrefs */

const PREF_BOUNDS = { zoomFov: [10, 70] };

/** @type {Map<string, NaPrefs>} */
const prefsCache = new Map();

/**
 * A player's preferences (cached).
 * @param {import('@minecraft/server').Player} player
 * @returns {NaPrefs}
 */
export function getPrefs(player) {
  let prefs = prefsCache.get(player.id);
  if (prefs) return prefs;
  let parsed = {};
  try {
    const stored = player.getDynamicProperty(PLAYER_KEY);
    if (typeof stored === 'string') parsed = JSON.parse(stored);
  } catch {
    // Unreadable preferences fall back to defaults.
  }
  prefs = sanitize(makeDefaultPrefs(), parsed, PREF_BOUNDS);
  prefsCache.set(player.id, prefs);
  return prefs;
}

/**
 * Change and store some of a player's preferences.
 * @param {import('@minecraft/server').Player} player
 * @param {Partial<NaPrefs>} patch
 * @returns {NaPrefs}
 */
export function setPrefs(player, patch) {
  const prefs = sanitize(makeDefaultPrefs(), { ...getPrefs(player), ...patch }, PREF_BOUNDS);
  prefsCache.set(player.id, prefs);
  player.setDynamicProperty(PLAYER_KEY, JSON.stringify(prefs));
  return prefs;
}

/**
 * Drop a player's cached preferences (on leave).
 * @param {string} playerId
 */
export function forgetPrefs(playerId) {
  prefsCache.delete(playerId);
}
