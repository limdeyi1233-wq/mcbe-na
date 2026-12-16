// Static checks for the packs, run before every build:
//  - every JSON file parses
//  - manifests: unique UUIDs, the behavior pack depends on the resource pack, script entry exists,
//    every declared subpack folder exists
//  - every translation key used by the scripts exists in every language, with the same number of
//    %s placeholders as the call passes arguments

import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BP = join(ROOT, 'packs', 'behavior_pack');
const RP = join(ROOT, 'packs', 'resource_pack');
const UI = join(ROOT, 'packs', 'instant_ui');

/** UI transition variables the instant UI pack may override (all exist in vanilla _global_variables.json). */
export const UI_TRANSITION_VARIABLES = [
  '$transition_time_push_size',
  '$transition_time_pop_size',
  '$transition_time_push',
  '$transition_time_pop',
  '$container_transition_time_push',
  '$container_transition_time_pop',
];

/** @type {string[]} */
const errors = [];
const fail = (/** @type {string} */ m) => errors.push(m);

/** @param {string} dir @returns {Promise<string[]>} */
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else out.push(path);
  }
  return out;
}

/** @param {string} text */
export function parseLang(text) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith('##')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    map.set(line.slice(0, eq), line.slice(eq + 1));
  }
  return map;
}

/** @param {string} s */
const placeholders = (s) => (s.match(/%s/g) ?? []).length;

/**
 * Find calls like tr('key', a, b) / msg('key', a) and return [key, argCount] pairs.
 * Arguments are split on top-level commas.
 * @param {string} src
 * @returns {{key: string, args: number}[]}
 */
export function findCalls(src) {
  const out = [];
  const re = /\b(?:tr|msg)\(\s*'([a-z0-9_.]+)'/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let depth = 0;
    let args = 0;
    let quote = '';
    for (; i < src.length; i++) {
      const ch = src[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = '';
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') quote = ch;
      else if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) {
        if (depth === 0) break;
        depth--;
      } else if (ch === ',' && depth === 0) args++;
    }
    out.push({ key: m[1], args });
  }
  return out;
}

async function checkJson() {
  for (const file of [...(await walk(BP)), ...(await walk(RP)), ...(await walk(UI))]) {
    if (!file.endsWith('.json')) continue;
    try {
      JSON.parse(await readFile(file, 'utf8'));
    } catch (err) {
      fail(`${relative(ROOT, file)}: invalid JSON (${err})`);
    }
  }
}

async function checkManifests() {
  const bp = JSON.parse(await readFile(join(BP, 'manifest.json'), 'utf8'));
  const rp = JSON.parse(await readFile(join(RP, 'manifest.json'), 'utf8'));
  const ui = JSON.parse(await readFile(join(UI, 'manifest.json'), 'utf8'));
  const uuids = [bp, rp, ui].flatMap((m) => [m.header.uuid, ...m.modules.map((/** @type {{uuid: string}} */ mod) => mod.uuid)]);
  if (!existsSync(join(UI, 'pack_icon.png'))) fail('instant UI pack has no pack_icon.png');
  const vars = JSON.parse(await readFile(join(UI, 'ui', '_global_variables.json'), 'utf8'));
  for (const [key, value] of Object.entries(vars)) {
    if (!UI_TRANSITION_VARIABLES.includes(key)) fail(`instant UI overrides unexpected variable ${key}`);
    // Zero-length animations might never fire their end events, which close screens; keep them tiny instead.
    if (typeof value !== 'number' || value <= 0 || value > 0.05) fail(`instant UI ${key} should be a small positive number`);
  }
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  for (const u of uuids) if (!uuidRe.test(u)) fail(`bad UUID ${u}`);
  if (new Set(uuids).size !== uuids.length) fail('manifest UUIDs are not unique');

  const dep = bp.dependencies.find((d) => d.uuid === rp.header.uuid);
  if (!dep) fail('behavior pack does not depend on the resource pack');
  else if (JSON.stringify(dep.version) !== JSON.stringify(rp.header.version)) fail('resource pack dependency version mismatch');
  if (JSON.stringify(bp.header.version) !== JSON.stringify(rp.header.version)) fail('pack versions differ');

  const script = bp.modules.find((m) => m.type === 'script');
  if (!script || !existsSync(join(BP, script.entry))) fail('script entry missing');

  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  for (const name of ['@minecraft/server', '@minecraft/server-ui']) {
    const d = bp.dependencies.find((x) => x.module_name === name);
    if (!d) fail(`manifest lacks ${name}`);
    else if (pkg.devDependencies[name] !== d.version) fail(`${name}: manifest ${d.version} != package.json ${pkg.devDependencies[name]}`);
  }

  for (const sub of rp.subpacks ?? []) {
    if (!existsSync(join(RP, 'subpacks', sub.folder_name))) fail(`subpack folder ${sub.folder_name} missing`);
  }
}

async function checkLang() {
  const scriptsDir = join(BP, 'scripts');
  const calls = [];
  for (const file of await walk(scriptsDir)) {
    if (file.endsWith('.js')) calls.push(...findCalls(await readFile(file, 'utf8')));
  }
  // Keys built from template strings.
  const dynamic = [
    ...['overworld', 'nether', 'the_end'].map((d) => `na.dim.${d}`),
    ...['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'].map((d) => `na.dir.${d}`),
  ].map((key) => ({ key, args: 0 }));

  const langs = JSON.parse(await readFile(join(RP, 'texts', 'languages.json'), 'utf8'));
  /** @type {Map<string, Map<string, string>>} */
  const tables = new Map();
  for (const lang of langs) {
    const text = await readFile(join(RP, 'texts', `${lang}.lang`), 'utf8');
    const table = parseLang(text);
    tables.set(lang, table);
    for (const [key, value] of table) {
      if (value.includes('##') || value.includes('\t')) fail(`${lang}: ${key} contains "##" or a tab (Bedrock treats it as a comment)`);
    }
  }

  for (const { key, args } of [...calls, ...dynamic]) {
    for (const [lang, table] of tables) {
      const value = table.get(key);
      if (value === undefined) fail(`${lang}: missing ${key}`);
      else if (placeholders(value) !== args) fail(`${lang}: ${key} has ${placeholders(value)} %s but is called with ${args} argument(s)`);
    }
  }

  const [first, ...rest] = [...tables.entries()];
  for (const [lang, table] of rest) {
    for (const key of first[1].keys()) if (!table.has(key)) fail(`${lang}: missing ${key} (present in ${first[0]})`);
    for (const key of table.keys()) if (!first[1].has(key)) fail(`${first[0]}: missing ${key} (present in ${lang})`);
  }

  for (const lang of JSON.parse(await readFile(join(BP, 'texts', 'languages.json'), 'utf8'))) {
    const table = parseLang(await readFile(join(BP, 'texts', `${lang}.lang`), 'utf8'));
    if (!table.has('pack.name') || !table.has('pack.description')) fail(`behavior pack ${lang}.lang lacks pack.name/description`);
  }
  return calls.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await checkJson();
  await checkManifests();
  const n = await checkLang();
  if (errors.length) {
    for (const e of errors) console.error(`✗ ${e}`);
    process.exit(1);
  }
  console.log(`✓ packs valid (${n} translated calls checked)`);
}
