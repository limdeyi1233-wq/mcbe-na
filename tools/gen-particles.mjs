// Generates the resource pack's particle subpacks from Mojang's official vanilla particle files
// (github.com/Mojang/bedrock-samples). Each tier overrides a handful of heavy, data-driven
// particles with fewer particles, shorter lifetimes and/or no per-particle block collision.
//
//   node tools/gen-particles.mjs            download (cached in .cache/) and regenerate
//   node tools/gen-particles.mjs --offline  only use the cache
//
// The generated files are committed, so players never need to run this.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'vanilla-particles');
const OUT = join(ROOT, 'packs', 'resource_pack', 'subpacks');
const SOURCE = 'https://raw.githubusercontent.com/Mojang/bedrock-samples/main/resource_pack/particles/';
const OFFLINE = process.argv.includes('--offline');

/**
 * Rule fields:
 *   max         cap for emitter_rate_manual.max_particles (live particles per emitter)
 *   instScale   multiplier for emitter_rate_instant.num_particles
 *   life        cap for particle_lifetime_expression.max_lifetime, in seconds
 *   lifeScale   multiplier for particle_lifetime_expression.max_lifetime
 *   noCollision drop particle_motion_collision (per-particle collision is the costliest part)
 */
export const TIERS = {
  lite: {
    campfire_smoke: { max: 60, life: 3 },
    campfire_smoke_tall: { max: 60, life: 5 },
    cherry_leaves_particle: { max: 300, life: 8 },
    pale_oak_leaves_particle: { max: 300, life: 8 },
    spore_blossom_shower: { max: 80, life: 6 },
    mob_portal: { max: 250 },
    bubble_column_up: { max: 300 },
    bubble_column_down: { max: 300 },
    explosion_manual: { max: 40 },
    block_destruct: { instScale: 0.5 },
    block_slide: { instScale: 0.5 },
    firefly_particle: { lifeScale: 0.6 },
  },
  minimal: {
    campfire_smoke: { max: 16, life: 1.5, noCollision: true },
    campfire_smoke_tall: { max: 16, life: 2, noCollision: true },
    cherry_leaves_particle: { max: 60, life: 4, noCollision: true },
    pale_oak_leaves_particle: { max: 60, life: 4, noCollision: true },
    spore_blossom_shower: { max: 20, life: 3 },
    mob_portal: { max: 60 },
    bubble_column_up: { max: 80 },
    bubble_column_down: { max: 80 },
    explosion_manual: { max: 12, noCollision: true },
    block_destruct: { instScale: 0.25, noCollision: true },
    block_slide: { instScale: 0.25, noCollision: true },
    firefly_particle: { lifeScale: 0.35, noCollision: true },
  },
};

/**
 * Apply one rule to a parsed particle file (mutates and returns it).
 * @param {any} file
 * @param {{max?: number, instScale?: number, life?: number, lifeScale?: number, noCollision?: boolean}} rule
 */
export function applyRule(file, rule) {
  const c = file.particle_effect.components;
  const manual = c['minecraft:emitter_rate_manual'];
  if (rule.max !== undefined && manual) {
    manual.max_particles = typeof manual.max_particles === 'number' ? Math.min(manual.max_particles, rule.max) : rule.max;
  }
  const instant = c['minecraft:emitter_rate_instant'];
  if (rule.instScale !== undefined && instant) {
    const n = instant.num_particles;
    instant.num_particles =
      typeof n === 'number'
        ? Math.max(1, Math.round(n * rule.instScale))
        : `math.max(1, math.floor((${n}) * ${rule.instScale}))`;
  }
  const lifetime = c['minecraft:particle_lifetime_expression'];
  if (lifetime && lifetime.max_lifetime !== undefined) {
    let l = lifetime.max_lifetime;
    if (rule.life !== undefined) l = typeof l === 'number' ? Math.min(l, rule.life) : `math.min(${rule.life}, ${l})`;
    if (rule.lifeScale !== undefined) {
      l = typeof l === 'number' ? Math.round(l * rule.lifeScale * 100) / 100 : `(${l}) * ${rule.lifeScale}`;
    }
    lifetime.max_lifetime = l;
  }
  if (rule.noCollision) delete c['minecraft:particle_motion_collision'];
  // The particle schema is unchanged since 1.10.0; using it keeps older clients happy.
  file.format_version = '1.10.0';
  return file;
}

/** @param {string} name */
async function loadVanilla(name) {
  const cached = join(CACHE, `${name}.json`);
  try {
    return JSON.parse(await readFile(cached, 'utf8'));
  } catch {
    if (OFFLINE) throw new Error(`${name}.json is not cached; run without --offline`);
  }
  const res = await fetch(`${SOURCE}${name}.json`);
  if (!res.ok) throw new Error(`download of ${name}.json failed: HTTP ${res.status}`);
  const text = await res.text();
  await mkdir(CACHE, { recursive: true });
  await writeFile(cached, text);
  return JSON.parse(text);
}

async function main() {
  for (const [tier, rules] of Object.entries(TIERS)) {
    const dir = join(OUT, tier, 'particles');
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (const [name, rule] of Object.entries(rules)) {
      const file = applyRule(await loadVanilla(name), rule);
      await writeFile(join(dir, `${name}.json`), `${JSON.stringify(file, null, 2)}\n`);
      console.log(`${tier}/${name}: ${file.particle_effect.description.identifier}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
