// Translatable messages. Every key lives in the resource pack's texts/*.lang files, so each
// player sees the add-on in their own game language (zh_CN and en_US are provided).

/** @typedef {import('@minecraft/server').RawMessage} RawMessage */

/** Chat prefix shown before every message from the add-on. */
export const PREFIX = { text: '§b[NA]§r ' };

/**
 * A translated fragment. Arguments fill the `%s` placeholders in order; an argument may itself
 * be a RawMessage (for example another translated word).
 * @param {string} key
 * @param {...(string | number | RawMessage)} args
 * @returns {RawMessage}
 */
export function tr(key, ...args) {
  if (args.length === 0) return { translate: key };
  if (args.every((a) => typeof a !== 'object')) return { translate: key, with: args.map(String) };
  return {
    translate: key,
    with: { rawtext: args.map((a) => (typeof a === 'object' ? a : { text: String(a) })) },
  };
}

/**
 * Join fragments into one message. Plain strings become text fragments.
 * @param {...(string | RawMessage)} parts
 * @returns {RawMessage}
 */
export function raw(...parts) {
  return { rawtext: parts.map((p) => (typeof p === 'string' ? { text: p } : p)) };
}

/**
 * A prefixed chat message.
 * @param {string} key
 * @param {...(string | number | RawMessage)} args
 * @returns {RawMessage}
 */
export function msg(key, ...args) {
  return raw(PREFIX, tr(key, ...args));
}

/**
 * Lines joined by newlines.
 * @param {RawMessage[]} lines
 * @returns {RawMessage}
 */
export function lines(lines) {
  /** @type {RawMessage[]} */
  const parts = [];
  lines.forEach((line, i) => {
    if (i > 0) parts.push({ text: '\n' });
    parts.push(line);
  });
  return { rawtext: parts };
}

/**
 * Translated on/off word.
 * @param {boolean} value
 */
export function onOff(value) {
  return tr(value ? 'na.common.on' : 'na.common.off');
}
