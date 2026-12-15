// Pure helpers with no dependency on the game API, so they can be unit-tested with Node.

/**
 * Clamp a number into [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Copy `input` onto the shape of `defaults`: unknown keys are dropped, values of the wrong
 * type fall back to the default, and numbers are clamped to `bounds` (same nesting as defaults).
 * Integers stay integers when the default is an integer.
 * @template T
 * @param {T} defaults
 * @param {any} input
 * @param {any} [bounds]
 * @returns {T}
 */
export function sanitize(defaults, input, bounds) {
  /** @type {any} */
  const out = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const [key, def] of Object.entries(/** @type {any} */ (defaults))) {
    const value = src[key];
    const bound = bounds ? bounds[key] : undefined;
    if (def !== null && typeof def === 'object' && !Array.isArray(def)) {
      out[key] = sanitize(def, value, bound);
    } else if (typeof def === 'number') {
      let n = typeof value === 'number' ? value : Number(value);
      if (value === undefined || value === null || value === '' || !Number.isFinite(n)) n = def;
      if (Array.isArray(bound)) n = clamp(n, bound[0], bound[1]);
      if (Number.isInteger(def)) n = Math.round(n);
      out[key] = n;
    } else if (typeof def === 'boolean') {
      out[key] = typeof value === 'boolean' ? value : def;
    } else if (typeof def === 'string') {
      out[key] = typeof value === 'string' ? value.slice(0, 2000) : def;
    } else {
      out[key] = def;
    }
  }
  return out;
}

/**
 * Parse a comma / whitespace separated list of identifiers. Adds the `minecraft:` namespace
 * when none is given and lower-cases everything.
 * @param {string} text
 * @returns {string[]}
 */
export function parseIdList(text) {
  if (!text) return [];
  const out = new Set();
  for (const raw of String(text).split(/[\s,，;；]+/)) {
    const id = raw.trim().toLowerCase();
    if (!id) continue;
    if (!/^[a-z0-9_.\-]+(:[a-z0-9_.\-/]+)?$/.test(id)) continue;
    out.add(id.includes(':') ? id : `minecraft:${id}`);
  }
  return [...out];
}

/**
 * Chunk coordinate of a block coordinate (16x16 columns).
 * @param {number} v
 */
export function toChunk(v) {
  return Math.floor(v / 16);
}

/**
 * Key that identifies the chunk column containing a location.
 * @param {{x:number, z:number}} loc
 */
export function chunkKey(loc) {
  return `${toChunk(loc.x)},${toChunk(loc.z)}`;
}

/**
 * @param {string} key a value returned by chunkKey
 * @returns {{cx:number, cz:number}}
 */
export function parseChunkKey(key) {
  const [cx, cz] = key.split(',').map(Number);
  return { cx, cz };
}

/** Eight compass directions, indexed from south (Bedrock yaw 0) clockwise in yaw order. */
export const FACINGS = ['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'];

/**
 * Compass direction for a Bedrock yaw angle (0 = south/+Z, 90 = west/-X, 180 = north, -90 = east).
 * @param {number} yaw
 * @returns {string} one of FACINGS
 */
export function facingFromYaw(yaw) {
  const normalized = ((yaw % 360) + 360) % 360;
  return FACINGS[Math.round(normalized / 45) % 8];
}

/**
 * Rolling record of tick-to-tick intervals, used to compute TPS like the Java `/tick query`
 * or Spark. Gaps longer than `pauseThresholdMs` are treated as a paused game (single-player pause
 * menu, clock jump) rather than lag, so they do not drag the average down.
 */
export class TickTimer {
  /**
   * @param {number} [size] number of intervals kept (1200 = 60 seconds at 20 TPS)
   * @param {number} [pauseThresholdMs]
   */
  constructor(size = 1200, pauseThresholdMs = 3000) {
    this.size = size;
    this.pauseThresholdMs = pauseThresholdMs;
    this.intervals = new Float64Array(size);
    this.head = 0;
    this.count = 0;
    this.last = 0;
  }

  /** @param {number} now timestamp in milliseconds */
  tick(now) {
    if (this.last !== 0) {
      let dt = now - this.last;
      if (dt < 0 || dt > this.pauseThresholdMs) dt = 50;
      this.intervals[this.head] = dt;
      this.head = (this.head + 1) % this.size;
      if (this.count < this.size) this.count++;
    }
    this.last = now;
  }

  /**
   * Mean milliseconds between the last `window` ticks.
   * @param {number} window
   */
  avgInterval(window) {
    const n = Math.min(window, this.count);
    if (n === 0) return 50;
    let sum = 0;
    for (let i = 1; i <= n; i++) sum += this.intervals[(this.head - i + this.size) % this.size];
    return sum / n;
  }

  /**
   * Ticks per second over the last `window` ticks, capped at 20.
   * @param {number} window
   */
  tps(window) {
    return Math.min(20, 1000 / Math.max(this.avgInterval(window), 1e-6));
  }
}

/**
 * Colour code for a TPS value.
 * @param {number} tps
 */
export function tpsColor(tps) {
  if (tps >= 18) return '§a';
  if (tps >= 15) return '§e';
  if (tps >= 10) return '§6';
  return '§c';
}

/**
 * Format a number with a fixed number of decimals.
 * @param {number} n
 * @param {number} [digits]
 */
export function fixed(n, digits = 1) {
  return Number.isFinite(n) ? n.toFixed(digits) : '-';
}

/**
 * The `limit` highest entries of a Map<string, number> by value.
 * @param {Map<string, number>} map
 * @param {number} limit
 * @returns {[string, number][]}
 */
export function topEntries(map, limit) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

/**
 * Strip the `minecraft:` namespace for display.
 * @param {string} id
 */
export function shortId(id) {
  return id.startsWith('minecraft:') ? id.slice(10) : id;
}
