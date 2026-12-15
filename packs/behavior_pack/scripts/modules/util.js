import { PlayerPermissionLevel, system, world } from '@minecraft/server';

/** The vanilla dimensions scanned by the add-on. */
export const DIMENSIONS = ['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end'];

/**
 * Whether a player is an operator.
 * @param {import('@minecraft/server').Player} player
 */
export function isOp(player) {
  try {
    return player.playerPermissionLevel === PlayerPermissionLevel.Operator;
  } catch {
    return false;
  }
}

/**
 * Send a message to every online operator.
 * @param {import('@minecraft/server').RawMessage | string} message
 */
export function notifyOps(message) {
  for (const player of world.getPlayers()) {
    if (isOp(player)) player.sendMessage(message);
  }
}

/**
 * Resolve after a number of ticks.
 * @param {number} ticks
 * @returns {Promise<void>}
 */
export function sleep(ticks) {
  return new Promise((resolve) => system.runTimeout(() => resolve(), ticks));
}

/**
 * Run `fn`, logging instead of throwing, so one failing feature never stops the others.
 * @param {string} label
 * @param {() => void} fn
 */
export function guarded(label, fn) {
  try {
    fn();
  } catch (err) {
    console.warn(`[NA Optimizer] ${label}: ${err}`);
  }
}
