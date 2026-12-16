// Packages the add-on:
//   dist/NA-Optimizer-<version>.mcaddon   both packs; double-click to import into Minecraft
//   dist/NA-Optimizer-BP-<version>.mcpack
//   dist/NA-Optimizer-RP-<version>.mcpack
//   dist/NA-Optimizer-InstantUI-<version>.mcpack   optional pack without UI transition animations
// Uses only Node built-ins (a minimal ZIP writer), so it works on Windows, macOS and Linux.

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

/** CRC-32, using zlib's when available (Node 22.2+). */
const crc32 =
  typeof zlib.crc32 === 'function'
    ? (/** @type {Buffer} */ b) => zlib.crc32(b) >>> 0
    : (() => {
        const table = new Uint32Array(256).map((_, n) => {
          let c = n;
          for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
          return c >>> 0;
        });
        return (/** @type {Buffer} */ b) => {
          let c = 0xffffffff;
          for (const byte of b) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
          return (c ^ 0xffffffff) >>> 0;
        };
      })();

/**
 * Build a ZIP archive.
 * @param {{name: string, data?: Buffer}[]} entries directories end with '/' and have no data
 * @returns {Buffer}
 */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  // Fixed timestamp (2026-01-01 00:00) so builds are reproducible.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const { name, data = Buffer.alloc(0) } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const isDir = name.endsWith('/');
    const deflated = isDir ? data : zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = !isDir && deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(useDeflate ? 8 : 0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(isDir ? 0x10 : 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/**
 * Every file and directory under `dir`, skipping dot-files, as ZIP entries under `prefix`.
 * @param {string} dir
 * @param {string} prefix
 */
async function collect(dir, prefix) {
  /** @type {{name: string, data?: Buffer}[]} */
  const out = [];
  /** @param {string} current */
  async function visit(current) {
    const entries = (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const path = join(current, entry.name);
      const rel = relative(dir, path).split(sep).join('/');
      if (entry.isDirectory()) {
        out.push({ name: `${prefix}${rel}/` });
        await visit(path);
      } else {
        out.push({ name: `${prefix}${rel}`, data: await readFile(path) });
      }
    }
  }
  await visit(dir);
  return out;
}

async function main() {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  const version = pkg.version;
  const bpManifest = JSON.parse(await readFile(join(ROOT, 'packs/behavior_pack/manifest.json'), 'utf8'));
  if (bpManifest.header.version.join('.') !== version) {
    throw new Error(`package.json version ${version} != manifest version ${bpManifest.header.version.join('.')}`);
  }

  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });

  const bp = await collect(join(ROOT, 'packs/behavior_pack'), '');
  const rp = await collect(join(ROOT, 'packs/resource_pack'), '');
  const ui = await collect(join(ROOT, 'packs/instant_ui'), '');
  const addon = [
    { name: 'NA_Optimizer_BP/' },
    ...(await collect(join(ROOT, 'packs/behavior_pack'), 'NA_Optimizer_BP/')),
    { name: 'NA_Optimizer_RP/' },
    ...(await collect(join(ROOT, 'packs/resource_pack'), 'NA_Optimizer_RP/')),
    { name: 'NA_Optimizer_InstantUI/' },
    ...(await collect(join(ROOT, 'packs/instant_ui'), 'NA_Optimizer_InstantUI/')),
  ];

  const outputs = [
    [`NA-Optimizer-${version}.mcaddon`, zip(addon)],
    [`NA-Optimizer-BP-${version}.mcpack`, zip(bp)],
    [`NA-Optimizer-RP-${version}.mcpack`, zip(rp)],
    [`NA-Optimizer-InstantUI-${version}.mcpack`, zip(ui)],
  ];
  for (const [name, data] of outputs) {
    await writeFile(join(DIST, /** @type {string} */ (name)), /** @type {Buffer} */ (data));
    console.log(`dist/${name}  ${(/** @type {Buffer} */ (data).length / 1024).toFixed(1)} KiB`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
