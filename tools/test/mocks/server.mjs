// A small in-memory imitation of @minecraft/server: enough of the API surface used by the pack,
// with a manual clock (advance(ticks)) so tests can fast-forward time.

export const PlayerPermissionLevel = { Visitor: 0, Member: 1, Operator: 2, Custom: 3 };
export const CommandPermissionLevel = { Any: 0, GameDirectors: 1, Admin: 2, Host: 3, Owner: 4 };
export const CustomCommandParamType = { Integer: 'Integer', String: 'String', Boolean: 'Boolean' };
export const CustomCommandStatus = { Success: 0, Failure: 1 };
export const EasingType = { OutQuad: 'OutQuad', Linear: 'Linear' };
export const EntityComponentTypes = { Equippable: 'minecraft:equippable' };
export const EquipmentSlot = { Mainhand: 'Mainhand' };

function signal() {
  const handlers = [];
  return {
    handlers,
    subscribe(fn, options) {
      handlers.push({ fn, options });
      return fn;
    },
    fire(ev) {
      for (const { fn, options } of handlers) {
        if (options?.entityTypes && ev.deadEntity && !options.entityTypes.includes(ev.deadEntity.typeId)) continue;
        fn(ev);
      }
    },
  };
}

// ---- clock -------------------------------------------------------------------------------
let nowMs = 1_700_000_000_000;
const realDateNow = Date.now;
Date.now = () => nowMs;
export function restoreDate() {
  Date.now = realDateNow;
}

const intervals = [];
const timeouts = [];
const jobs = [];
let nextId = 1;

export const system = {
  currentTick: 0,
  beforeEvents: { startup: signal() },
  runInterval(fn, ticks = 1) {
    const id = nextId++;
    intervals.push({ id, fn, ticks, next: this.currentTick + ticks });
    return id;
  },
  runTimeout(fn, ticks = 1) {
    const id = nextId++;
    timeouts.push({ id, fn, at: this.currentTick + ticks });
    return id;
  },
  run(fn) {
    return this.runTimeout(fn, 0);
  },
  runJob(gen) {
    const id = nextId++;
    jobs.push({ id, gen });
    return id;
  },
  clearRun(id) {
    const i = intervals.findIndex((x) => x.id === id);
    if (i >= 0) intervals.splice(i, 1);
  },
};

/** Number of generator steps a job may take per tick (the real game uses a time budget). */
export let jobStepsPerTick = 50;

/**
 * Advance the game by `ticks`, `msPerTick` milliseconds of wall time each (50 = healthy 20 TPS).
 * Uncaught errors from callbacks are collected in `errors`.
 */
export const errors = [];
export async function advance(ticks, msPerTick = 50) {
  for (let t = 0; t < ticks; t++) {
    system.currentTick++;
    nowMs += msPerTick;
    for (const timer of timeouts.filter((x) => x.at <= system.currentTick)) {
      timeouts.splice(timeouts.indexOf(timer), 1);
      try {
        timer.fn();
      } catch (err) {
        errors.push(err);
      }
    }
    for (const iv of [...intervals]) {
      if (iv.next <= system.currentTick) {
        iv.next += iv.ticks;
        try {
          iv.fn();
        } catch (err) {
          errors.push(err);
        }
      }
    }
    for (const job of [...jobs]) {
      for (let s = 0; s < jobStepsPerTick; s++) {
        let r;
        try {
          r = job.gen.next();
        } catch (err) {
          errors.push(err);
          r = { done: true };
        }
        if (r.done) {
          jobs.splice(jobs.indexOf(job), 1);
          break;
        }
      }
    }
    // Let promise continuations (form.show().then(...)) run.
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// ---- dynamic properties ---------------------------------------------------------------------
class PropertyHolder {
  constructor() {
    this._props = new Map();
  }
  getDynamicProperty(key) {
    return this._props.get(key);
  }
  setDynamicProperty(key, value) {
    if (value === undefined) this._props.delete(key);
    else this._props.set(key, value);
  }
}

// ---- entities ----------------------------------------------------------------------------------
let entityCounter = 0;

export class Entity extends PropertyHolder {
  constructor(typeId, dimension, location, extra = {}) {
    super();
    this.id = String(++entityCounter);
    this.typeId = typeId;
    this.dimension = dimension;
    this.location = { ...location };
    this.nameTag = extra.nameTag ?? '';
    this.families = extra.families ?? [];
    this.components = extra.components ?? {};
    this.velocity = extra.velocity ?? { x: 0, y: 0, z: 0 };
    this._valid = true;
  }
  get isValid() {
    return this._valid;
  }
  getComponent(id) {
    return this.components[id];
  }
  getVelocity() {
    return this.velocity;
  }
  remove() {
    if (!this._valid) throw new Error('entity already removed');
    this._valid = false;
    this.dimension._entities.delete(this);
  }
}

export class Player extends Entity {
  constructor(name, dimension, location, permission = PlayerPermissionLevel.Member) {
    super('minecraft:player', dimension, location, { families: ['player', 'mob'] });
    this.name = name;
    this.playerPermissionLevel = permission;
    this.messages = [];
    this.actionBar = undefined;
    this.sounds = [];
    this.commands = [];
    this.effects = new Map();
    this.isSneaking = false;
    this.mainhand = undefined;
    this.rotation = { x: 0, y: 0 };
    this.fov = undefined;
    const self = this;
    this.camera = {
      setFov(options) {
        self.fov = options.fov;
      },
      clear() {
        self.fov = undefined;
      },
    };
    this.onScreenDisplay = {
      setActionBar(text) {
        self.actionBar = text;
      },
    };
    this.components['minecraft:equippable'] = { getEquipment: () => self.mainhand };
  }
  sendMessage(m) {
    this.messages.push(m);
  }
  playSound(id, options) {
    this.sounds.push({ id, options });
  }
  getRotation() {
    return this.rotation;
  }
  runCommand(cmd) {
    this.commands.push(cmd);
    if (cmd === 'camera @s fov_clear') this.fov = undefined;
    return { successCount: 1 };
  }
  addEffect(type, duration, options) {
    this.effects.set(type, { typeId: type, duration, amplifier: options?.amplifier ?? 0, isValid: true });
  }
  getEffect(type) {
    return this.effects.get(type);
  }
  removeEffect(type) {
    return this.effects.delete(type);
  }
}

// ---- dimensions & world -----------------------------------------------------------------------
class Dimension {
  constructor(id) {
    this.id = id;
    this._entities = new Set();
  }
  spawn(typeId, location, extra) {
    const e = new Entity(typeId, this, location, extra);
    this._entities.add(e);
    return e;
  }
  addPlayer(player) {
    this._entities.add(player);
  }
  getEntities(options = {}) {
    return [...this._entities].filter((e) => {
      if (options.type && e.typeId !== options.type) return false;
      if (options.excludeTypes?.includes(e.typeId)) return false;
      if (options.families && !options.families.every((f) => e.families.includes(f))) return false;
      if (options.excludeFamilies?.some((f) => e.families.includes(f))) return false;
      return true;
    });
  }
  getBiome() {
    return { id: 'minecraft:plains' };
  }
  getLightLevel() {
    return 12;
  }
  getSkyLightLevel() {
    return 15;
  }
}

const dimensions = new Map(
  ['minecraft:overworld', 'minecraft:nether', 'minecraft:the_end'].map((id) => [id, new Dimension(id)]),
);

class World extends PropertyHolder {
  constructor() {
    super();
    this.broadcasts = [];
    this.afterEvents = {
      worldLoad: signal(),
      entityDie: signal(),
      playerLeave: signal(),
      playerSpawn: signal(),
    };
  }
  getDimension(id) {
    const d = dimensions.get(id);
    if (!d) throw new Error(`unknown dimension ${id}`);
    return d;
  }
  getPlayers() {
    return [...dimensions.values()].flatMap((d) => [...d._entities].filter((e) => e instanceof Player));
  }
  sendMessage(m) {
    this.broadcasts.push(m);
    for (const p of this.getPlayers()) p.sendMessage(m);
  }
}

export const world = new World();
