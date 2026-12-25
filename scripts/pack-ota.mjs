import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

// Precomputed standard IEEE 802.3 CRC-32 table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFilesRecursive(rootDir, currentDir = rootDir, acc = []) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const absPath = path.join(currentDir, entry.name);
    const relPosix = path.relative(rootDir, absPath).split(path.sep).join('/');

    // Never include previously generated dist/ota/ inside the web bundle zip
    if (relPosix === 'ota' || relPosix.startsWith('ota/')) {
      continue;
    }

    if (entry.isDirectory()) {
      collectFilesRecursive(rootDir, absPath, acc);
    } else if (entry.isFile()) {
      acc.push({ absPath, relPosix });
    }
  }
  return acc;
}

/**
 * Pure cross-platform PKZIP creator (Windows/macOS/Linux) with guaranteed POSIX `/` entry paths.
 */
export function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { relPosix, data } of entries) {
    const nameBuf = Buffer.from(relPosix, 'utf8');
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const checksum = crc32(data);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // compression method: deflate
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0, 14); // mod date
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Reads entry names directly from a ZIP Central Directory for automated integrity checks.
 */
export function listZipEntries(zipBuffer) {
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP buffer: EOCD record not found');
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  let pos = zipBuffer.readUInt32LE(eocdOffset + 16);
  const names = [];

  for (let i = 0; i < entryCount; i++) {
    if (zipBuffer.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory entry at byte ${pos}`);
    }
    const nameLen = zipBuffer.readUInt16LE(pos + 28);
    const extraLen = zipBuffer.readUInt16LE(pos + 30);
    const commentLen = zipBuffer.readUInt16LE(pos + 32);
    names.push(zipBuffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8'));
    pos += 46 + nameLen + extraLen + commentLen;
  }

  return names;
}

export function packOtaBundle(options = {}) {
  const pkgPath = options.pkgPath ?? path.join(PROJECT_ROOT, 'package.json');
  const distDir = options.distDir ?? path.join(PROJECT_ROOT, 'dist');
  const outOtaDir = options.outOtaDir ?? path.join(PROJECT_ROOT, 'dist-ota', 'ota');
  const mirrorToDist = options.mirrorToDist ?? true;

  if (!fs.existsSync(distDir)) {
    throw new Error(`Build directory not found: ${distDir}. Run "npm run build" first.`);
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = String(options.version ?? pkg.version).trim();
  const minNativeVersion = String(options.minNativeVersion ?? process.env.MIN_NATIVE_VERSION ?? '1').trim();
  const rawBaseUrl = String(
    options.baseUrl ?? process.env.OTA_BASE_URL ?? 'https://abdelrahmanshams200214-max.github.io/kingdom-of-light'
  ).replace(/\/+$/, '');

  const files = collectFilesRecursive(distDir);
  if (!files.some((f) => f.relPosix === 'index.html')) {
    throw new Error('dist/index.html is required at the root of the OTA bundle!');
  }

  const zipEntries = files.map((f) => ({
    relPosix: f.relPosix,
    data: fs.readFileSync(f.absPath)
  }));
  const zipBuffer = buildZipBuffer(zipEntries);
  const checksum = crypto.createHash('sha256').update(zipBuffer).digest('hex');

  const zipFileName = `bundle-${version}.zip`;
  const manifest = {
    version,
    minNativeVersion,
    url: `${rawBaseUrl}/ota/${zipFileName}`,
    checksum,
    notes: {
      ar: String(process.env.OTA_NOTES_AR ?? 'تحسينات جديدة وإصلاحات في مملكة النور.'),
      en: String(process.env.OTA_NOTES_EN ?? 'New improvements and fixes in Kingdom of Light.')
    }
  };

  fs.mkdirSync(outOtaDir, { recursive: true });
  const zipPath = path.join(outOtaDir, zipFileName);
  const manifestPath = path.join(outOtaDir, 'latest.json');
  fs.writeFileSync(zipPath, zipBuffer);
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  if (mirrorToDist) {
    const distOtaDir = path.join(distDir, 'ota');
    fs.mkdirSync(distOtaDir, { recursive: true });
    fs.writeFileSync(path.join(distOtaDir, zipFileName), zipBuffer);
    fs.writeFileSync(path.join(distOtaDir, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return {
    zipPath,
    manifestPath,
    manifest,
    entryNames: listZipEntries(zipBuffer),
    zipBytes: zipBuffer.length
  };
}

/**
 * Verifies the generated OTA ZIP & manifest on disk:
 * - index.html is strictly at the root of the ZIP (not inside dist/)
 * - all ZIP entries use forward slashes `/`
 * - no nested ota/ files exist inside the ZIP
 * - actual SHA-256 of the ZIP matches latest.json checksum verbatim
 */
export function verifyOtaBundleOnDisk(options = {}) {
  const otaDir = options.otaDir ?? path.join(options.distDir ?? path.join(PROJECT_ROOT, 'dist'), 'ota');
  const manifestPath = path.join(otaDir, 'latest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const zipFileName = `bundle-${manifest.version}.zip`;
  const zipPath = path.join(otaDir, zipFileName);
  const zipBuffer = fs.readFileSync(zipPath);
  const actualSha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
  const entryNames = listZipEntries(zipBuffer);

  const hasRootIndex = entryNames.includes('index.html');
  const hasBackslash = entryNames.some((n) => n.includes('\\'));
  const hasNestedOta = entryNames.some((n) => n === 'ota' || n.startsWith('ota/'));
  const checksumMatches = actualSha256 === manifest.checksum;

  return {
    ok: hasRootIndex && !hasBackslash && !hasNestedOta && checksumMatches,
    manifest,
    actualSha256,
    entryNames,
    hasRootIndex,
    hasBackslash,
    hasNestedOta,
    checksumMatches
  };
}

/**
 * Packs and verifies the real dist/ directory when present, or a clean temporary fixture
 * when running `npm test` on a fresh checkout prior to `npm run build`.
 */
export function testPackAndVerifyOta(baseUrl = 'https://example.github.io/kingdom-of-light') {
  const realDist = path.join(PROJECT_ROOT, 'dist');
  const hasRealDist = fs.existsSync(path.join(realDist, 'index.html'));
  if (hasRealDist) {
    const packed = packOtaBundle({ baseUrl, mirrorToDist: true });
    const verified = verifyOtaBundleOnDisk({ distDir: realDist });
    return { usedRealDist: true, packed, verified };
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kol-ota-test-'));
  try {
    const tmpDist = path.join(tmpRoot, 'dist');
    const tmpAssets = path.join(tmpDist, 'assets');
    const tmpOut = path.join(tmpRoot, 'dist-ota', 'ota');
    fs.mkdirSync(tmpAssets, { recursive: true });
    fs.writeFileSync(path.join(tmpDist, 'index.html'), '<!doctype html><title>Kingdom of Light</title>', 'utf8');
    fs.writeFileSync(path.join(tmpAssets, 'index-test.js'), 'console.info("kol");', 'utf8');

    const packed = packOtaBundle({
      distDir: tmpDist,
      outOtaDir: tmpOut,
      baseUrl,
      mirrorToDist: true
    });
    const verified = verifyOtaBundleOnDisk({ distDir: tmpDist });
    return { usedRealDist: false, packed, verified };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

// CLI execution entrypoint
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const result = packOtaBundle();
  process.stdout.write(
    `OTA bundle packed: ${path.relative(PROJECT_ROOT, result.zipPath)} (${(result.zipBytes / 1024).toFixed(2)} kB)\n` +
      `SHA-256: ${result.manifest.checksum}\n` +
      `Entries: ${result.entryNames.join(', ')}\n`
  );
}
