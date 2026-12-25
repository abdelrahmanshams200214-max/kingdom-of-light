import { describe, expect, it } from 'vitest';
import { packOtaBundle, verifyOtaBundleOnDisk } from '../scripts/pack-ota.mjs';
import { compareSemver, evaluateManifest } from '../src/core/OtaUpdater';

const VALID_SHA256 = 'a'.repeat(64);

describe('Release & Self-Hosted OTA Updater (Capacitor + Capgo)', () => {
  it('compares semantic versions accurately including multi-digit patches and v-prefixes', () => {
    expect(compareSemver('0.1.10', '0.1.9')).toBe(1);
    expect(compareSemver('0.1.9', '0.1.10')).toBe(-1);
    expect(compareSemver('v0.2.0', '0.1.9')).toBe(1);
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.2.3', '2.0.0')).toBe(-1);
  });

  it('evaluates OTA manifests safely: enforces HTTPS, SHA-256 checksum, minNativeVersion, and semver ordering', () => {
    // Reject non-HTTPS insecure URL
    const insecure = evaluateManifest(
      {
        version: '0.2.0',
        minNativeVersion: '1',
        url: 'http://example.com/ota/bundle-0.2.0.zip',
        checksum: VALID_SHA256
      },
      '0.1.0',
      '1'
    );
    expect(insecure.shouldUpdate).toBe(false);
    expect(insecure.reason).toBe('invalid_url');

    // Reject missing/empty checksum
    const noChecksum = evaluateManifest(
      {
        version: '0.2.0',
        minNativeVersion: '1',
        url: 'https://example.com/ota/bundle-0.2.0.zip',
        checksum: ''
      },
      '0.1.0',
      '1'
    );
    expect(noChecksum.shouldUpdate).toBe(false);
    expect(noChecksum.reason).toBe('missing_checksum');

    // Reject when native APK is older than minNativeVersion
    const needsNative = evaluateManifest(
      {
        version: '0.3.0',
        minNativeVersion: '2',
        url: 'https://example.com/ota/bundle-0.3.0.zip',
        checksum: VALID_SHA256
      },
      '0.1.0',
      '1'
    );
    expect(needsNative.shouldUpdate).toBe(false);
    expect(needsNative.reason).toBe('native_upgrade_required');

    // Ignore equal or older web bundle versions
    const sameVer = evaluateManifest(
      {
        version: '0.1.0',
        minNativeVersion: '1',
        url: 'https://example.com/ota/bundle-0.1.0.zip',
        checksum: VALID_SHA256
      },
      '0.1.0',
      '1'
    );
    expect(sameVer.shouldUpdate).toBe(false);
    expect(sameVer.reason).toBe('up_to_date');

    const olderVer = evaluateManifest(
      {
        version: '0.1.9',
        minNativeVersion: '1',
        url: 'https://example.com/ota/bundle-0.1.9.zip',
        checksum: VALID_SHA256
      },
      '0.1.10',
      '1'
    );
    expect(olderVer.shouldUpdate).toBe(false);
    expect(olderVer.reason).toBe('up_to_date');

    // Accept valid newer HTTPS manifest with SHA-256 checksum
    const valid = evaluateManifest(
      {
        version: '0.1.10',
        minNativeVersion: '1',
        url: 'https://user.github.io/kingdom-of-light/ota/bundle-0.1.10.zip',
        checksum: VALID_SHA256
      },
      '0.1.9',
      '1'
    );
    expect(valid.shouldUpdate).toBe(true);
    expect(valid.reason).toBe('update_available');
  });

  it('packs the real dist/ folder with index.html strictly at ZIP root and matching SHA-256 checksum', () => {
    const packed = packOtaBundle({
      baseUrl: 'https://example.github.io/kingdom-of-light',
      mirrorToDist: true
    });

    expect(packed.entryNames).toContain('index.html');
    expect(packed.manifest.url).toBe(
      `https://example.github.io/kingdom-of-light/ota/bundle-${packed.manifest.version}.zip`
    );

    const verified = verifyOtaBundleOnDisk();
    expect(verified.ok).toBe(true);
    expect(verified.hasRootIndex).toBe(true);
    expect(verified.hasBackslash).toBe(false);
    expect(verified.hasNestedOta).toBe(false);
    expect(verified.checksumMatches).toBe(true);
    expect(verified.actualSha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
