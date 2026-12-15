// Client-side comforts known from OptiFine: fullbright and zoom.

import { EasingType, EntityComponentTypes, EquipmentSlot, system, world } from '@minecraft/server';
import { getPrefs } from './config.js';

/** @typedef {import('@minecraft/server').Player} Player */

/** Night vision is re-applied before it drops under 10 s, where the screen would start to flicker. */
const NIGHT_VISION_TICKS = 600;
const NIGHT_VISION_REFRESH_BELOW = 400;

/** Player id -> why the player is zoomed ('toggle' or 'sneak'). */
const zoomed = new Map();

export function startVisuals() {
  system.runInterval(() => {
    for (const player of world.getPlayers()) {
      try {
        if (getPrefs(player).fullbright) applyFullbright(player);
      } catch {
        // Player leaving.
      }
    }
  }, 100);

  system.runInterval(() => {
    for (const player of world.getPlayers()) {
      try {
        updateSneakZoom(player);
      } catch {
        // Player leaving.
      }
    }
  }, 2);

  world.afterEvents.playerLeave.subscribe((ev) => zoomed.delete(ev.playerId));
}

/** @param {Player} player */
export function applyFullbright(player) {
  const current = player.getEffect('night_vision');
  if (current && current.duration > NIGHT_VISION_REFRESH_BELOW) return;
  player.addEffect('night_vision', NIGHT_VISION_TICKS, { amplifier: 0, showParticles: false });
}

/**
 * Remove the night vision applied by fullbright, but leave longer effects (e.g. from a potion).
 * @param {Player} player
 */
export function clearFullbright(player) {
  const current = player.getEffect('night_vision');
  if (current && current.duration <= NIGHT_VISION_TICKS) player.removeEffect('night_vision');
}

/**
 * @param {Player} player
 * @param {'toggle' | 'sneak'} reason
 */
function zoomIn(player, reason) {
  player.camera.setFov({ fov: getPrefs(player).zoomFov, easeOptions: { easeTime: 0.15, easeType: EasingType.OutQuad } });
  zoomed.set(player.id, reason);
}

/** @param {Player} player */
function zoomOut(player) {
  zoomed.delete(player.id);
  try {
    player.runCommand('camera @s fov_clear');
  } catch {
    player.camera.clear();
  }
}

/**
 * Toggle zoom. Returns true when zoom is now on.
 * @param {Player} player
 */
export function toggleZoom(player) {
  if (zoomed.has(player.id)) {
    zoomOut(player);
    return false;
  }
  zoomIn(player, 'toggle');
  return true;
}

/** @param {Player} player */
function updateSneakZoom(player) {
  const reason = zoomed.get(player.id);
  if (!getPrefs(player).sneakZoom) {
    if (reason === 'sneak') zoomOut(player);
    return;
  }
  if (reason === 'toggle') return;
  const wants = player.isSneaking && !hasItemInMainHand(player);
  if (wants && !reason) zoomIn(player, 'sneak');
  else if (!wants && reason === 'sneak') zoomOut(player);
}

/** @param {Player} player */
function hasItemInMainHand(player) {
  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  return equippable?.getEquipment(EquipmentSlot.Mainhand) !== undefined;
}
