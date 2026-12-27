import pkg from '../../package.json';

export const APP_VERSION: string = pkg.version;
export const NATIVE_VERSION = '2';
export const OTA_MANIFEST_URL: string = (import.meta.env.VITE_OTA_MANIFEST_URL ?? '').trim();

/**
 * Public Ed25519 verification key (64 hex chars = 32 bytes).
 * Public keys are safe to embed in client code; NEVER embed a private signing key here.
 * When non-empty, OtaUpdater strictly rejects any manifest without a valid Ed25519 signature.
 */
export const OTA_PUBLIC_KEY_HEX: string = (import.meta.env.VITE_OTA_PUBLIC_KEY_HEX ?? '').trim();

export const DEFAULT_OTA_ALLOWED_PREFIX =
  'https://abdelrahmanshams200214-max.github.io/kingdom-of-light/ota/';

/**
 * Derives the exact trusted `https://<origin>/<base>/ota/` directory prefix from a manifest URL.
 */
export function deriveAllowedOtaPrefix(manifestUrl: string): string | null {
  if (!manifestUrl) return null;
  try {
    const parsed = new URL(manifestUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    const lastSlash = parsed.pathname.lastIndexOf('/');
    if (lastSlash < 0) return null;
    const dirPath = parsed.pathname.slice(0, lastSlash + 1);
    if (!dirPath.endsWith('/ota/')) {
      return null;
    }
    return `${parsed.origin}${dirPath}`;
  } catch {
    return null;
  }
}

const derivedPrefix = deriveAllowedOtaPrefix(OTA_MANIFEST_URL);
export const OTA_ALLOWED_URL_PREFIXES: readonly string[] = derivedPrefix
  ? Array.from(new Set([derivedPrefix, DEFAULT_OTA_ALLOWED_PREFIX]))
  : [DEFAULT_OTA_ALLOWED_PREFIX];
