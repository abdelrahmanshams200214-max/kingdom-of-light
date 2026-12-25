import * as ed from '@noble/ed25519';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

ed.hashes.sha512 = (msg) => new Uint8Array(crypto.createHash('sha512').update(msg).digest());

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

function hexToBytes(hex) {
  const clean = String(hex ?? '').trim();
  if (clean.length !== 64 || !/^[a-f0-9]{64}$/i.test(clean)) return null;
  return new Uint8Array(Buffer.from(clean, 'hex'));
}

function bytesToHex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

export function buildCanonicalOtaPayload(version, minNativeVersion, url, checksum) {
  return `${version}|${minNativeVersion}|${url}|${checksum}`;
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

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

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
  const url = `${rawBaseUrl}/ota/${zipFileName}`;

  const rawPrivateKey = String(
    options.signingPrivateKeyHex ?? process.env.OTA_SIGNING_PRIVATE_KEY ?? ''
  ).trim();

  let signature = '';
  if (rawPrivateKey.length > 0) {
    const privBytes = hexToBytes(rawPrivateKey);
    if (!privBytes) {
      throw new Error('OTA_SIGNING_PRIVATE_KEY must be a 64-character hex Ed25519 private key!');
    }
    const payload = buildCanonicalOtaPayload(version, minNativeVersion, url, checksum);
    signature = bytesToHex(ed.sign(Buffer.from(payload, 'utf8'), privBytes));
  } else if (!options.silentUnsignedWarning) {
    process.stderr.write(
      '[pack-ota] Warning: OTA_SIGNING_PRIVATE_KEY is not set; writing unsigned latest.json (signature: ""). ' +
        'See docs/RELEASE_AND_OTA_GUIDE.md to generate an Ed25519 keypair for strict signature verification.\n'
    );
  }

  const manifest = {
    version,
    minNativeVersion,
    url,
    checksum,
    signature,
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

  let signatureValid = true;
  if (options.publicKeyHex) {
    const pubBytes = hexToBytes(options.publicKeyHex);
    const sigBytes = manifest.signature && manifest.signature.length === 128
      ? new Uint8Array(Buffer.from(manifest.signature, 'hex'))
      : null;
    if (!pubBytes || !sigBytes) {
      signatureValid = false;
    } else {
      const payload = buildCanonicalOtaPayload(
        manifest.version,
        manifest.minNativeVersion,
        manifest.url,
        manifest.checksum
      );
      signatureValid = ed.verify(sigBytes, Buffer.from(payload, 'utf8'), pubBytes, { zip215: false });
    }
  }

  return {
    ok: hasRootIndex && !hasBackslash && !hasNestedOta && checksumMatches && signatureValid,
    manifest,
    actualSha256,
    entryNames,
    hasRootIndex,
    hasBackslash,
    hasNestedOta,
    checksumMatches,
    signatureValid
  };
}

export function testPackAndVerifyOta(baseUrl = 'https://example.github.io/kingdom-of-light') {
  const testPrivHex = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
  const testPubHex = bytesToHex(ed.getPublicKey(hexToBytes(testPrivHex)));

  const realDist = path.join(PROJECT_ROOT, 'dist');
  const hasRealDist = fs.existsSync(path.join(realDist, 'index.html'));
  if (hasRealDist) {
    const packed = packOtaBundle({
      baseUrl,
      mirrorToDist: true,
      signingPrivateKeyHex: testPrivHex,
      silentUnsignedWarning: true
    });
    const verified = verifyOtaBundleOnDisk({ distDir: realDist, publicKeyHex: testPubHex });
    return { usedRealDist: true, packed, verified, publicKeyHex: testPubHex };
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
      mirrorToDist: true,
      signingPrivateKeyHex: testPrivHex,
      silentUnsignedWarning: true
    });
    const verified = verifyOtaBundleOnDisk({ distDir: tmpDist, publicKeyHex: testPubHex });
    return { usedRealDist: false, packed, verified, publicKeyHex: testPubHex };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const result = packOtaBundle();
  process.stdout.write(
    `OTA bundle packed: ${path.relative(PROJECT_ROOT, result.zipPath)} (${(result.zipBytes / 1024).toFixed(2)} kB)\n` +
      `SHA-256: ${result.manifest.checksum}\n` +
      `Ed25519 Signed: ${result.manifest.signature ? 'YES' : 'NO (unsigned dev fallback)'}\n` +
      `Entries: ${result.entryNames.join(', ')}\n`
  );
}
