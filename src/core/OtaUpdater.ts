import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import * as ed from '@noble/ed25519';
import {
  APP_VERSION,
  NATIVE_VERSION,
  OTA_ALLOWED_URL_PREFIXES,
  OTA_MANIFEST_URL,
  OTA_PUBLIC_KEY_HEX
} from '../config/release';
import type { LocalizedText } from '../types/gameTypes';
import type { I18nSystem } from './I18nSystem';

// Pure RFC-6234 SHA-512 implementation (BigInt) so @noble/ed25519 synchronous sign/verify
// works deterministically in Node, Vitest, and every Android WebView without WebCrypto Ed25519 support.
const SHA512_K: readonly bigint[] = [
  0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
  0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
  0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
  0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
  0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
  0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
  0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
  0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
  0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
  0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
  0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
  0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
  0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
  0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
  0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
  0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
  0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
  0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
  0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
  0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n
];

const MASK_64 = 0xffffffffffffffffn;

function rotr64(x: bigint, n: bigint): bigint {
  return ((x >> n) | (x << (64n - n))) & MASK_64;
}

export function sha512Bytes(msg: Uint8Array): Uint8Array<ArrayBuffer> {
  let h0 = 0x6a09e667f3bcc908n;
  let h1 = 0xbb67ae8584caa73bn;
  let h2 = 0x3c6ef372fe94f82bn;
  let h3 = 0xa54ff53a5f1d36f1n;
  let h4 = 0x510e527fade682d1n;
  let h5 = 0x9b05688c2b3e6c1fn;
  let h6 = 0x1f83d9abfb41bd6bn;
  let h7 = 0x5be0cd19137e2179n;

  const bitLen = BigInt(msg.length) * 8n;
  const rem = (msg.length + 1 + 16) % 128;
  const padZeroes = rem === 0 ? 0 : 128 - rem;
  const totalLen = msg.length + 1 + padZeroes + 16;
  const padded = new Uint8Array(totalLen);
  padded.set(msg, 0);
  padded[msg.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setBigUint64(totalLen - 8, bitLen, false);

  const w = new Array<bigint>(80).fill(0n);

  for (let offset = 0; offset < totalLen; offset += 128) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getBigUint64(offset + i * 8, false);
    }
    for (let i = 16; i < 80; i++) {
      const s0 = rotr64(w[i - 15], 1n) ^ rotr64(w[i - 15], 8n) ^ (w[i - 15] >> 7n);
      const s1 = rotr64(w[i - 2], 19n) ^ rotr64(w[i - 2], 61n) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK_64;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 80; i++) {
      const S1 = rotr64(e, 14n) ^ rotr64(e, 18n) ^ rotr64(e, 41n);
      const ch = (e & f) ^ (~e & MASK_64 & g);
      const temp1 = (h + S1 + ch + SHA512_K[i] + w[i]) & MASK_64;
      const S0 = rotr64(a, 28n) ^ rotr64(a, 34n) ^ rotr64(a, 39n);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) & MASK_64;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) & MASK_64;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & MASK_64;
    }

    h0 = (h0 + a) & MASK_64;
    h1 = (h1 + b) & MASK_64;
    h2 = (h2 + c) & MASK_64;
    h3 = (h3 + d) & MASK_64;
    h4 = (h4 + e) & MASK_64;
    h5 = (h5 + f) & MASK_64;
    h6 = (h6 + g) & MASK_64;
    h7 = (h7 + h) & MASK_64;
  }

  const outBuf = new ArrayBuffer(64);
  const outView = new DataView(outBuf);
  const hs = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    outView.setBigUint64(i * 8, hs[i], false);
  }
  return new Uint8Array(outBuf);
}

ed.hashes.sha512 = sha512Bytes;

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[a-f0-9]+$/i.test(clean)) {
    return null;
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export interface OtaManifest {
  version: string;
  minNativeVersion: string;
  url: string;
  checksum: string;
  signature?: string;
  notes?: LocalizedText;
}

export type OtaRejectReason =
  | 'invalid_manifest'
  | 'invalid_url'
  | 'untrusted_origin'
  | 'missing_checksum'
  | 'invalid_signature'
  | 'native_upgrade_required'
  | 'up_to_date';

export interface OtaEvaluationOptions {
  allowedUrlPrefixes?: readonly string[];
  publicKeyHex?: string;
}

export interface OtaEvaluationResult {
  shouldUpdate: boolean;
  reason: OtaRejectReason | 'update_available';
  manifest: OtaManifest | null;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;
export const OTA_RETRY_BACKOFF_MS = [30_000, 60_000, 120_000] as const;

export function buildOtaCanonicalPayload(
  manifest: Pick<OtaManifest, 'version' | 'minNativeVersion' | 'url' | 'checksum'>
): string {
  return `${manifest.version}|${manifest.minNativeVersion}|${manifest.url}|${manifest.checksum}`;
}

export function deriveOtaPublicKeyHex(privateKeyHex: string): string {
  const privBytes = hexToBytes(privateKeyHex);
  if (!privBytes || privBytes.length !== 32) {
    throw new Error('Ed25519 private key must be 32 bytes (64 hex characters)');
  }
  return bytesToHex(ed.getPublicKey(privBytes));
}

export function signOtaCanonicalPayload(payload: string, privateKeyHex: string): string {
  const privBytes = hexToBytes(privateKeyHex);
  if (!privBytes || privBytes.length !== 32) {
    throw new Error('Ed25519 private key must be 32 bytes (64 hex characters)');
  }
  const msgBytes = new TextEncoder().encode(payload);
  return bytesToHex(ed.sign(msgBytes, privBytes));
}

export function verifyOtaManifestSignature(
  manifest: Pick<OtaManifest, 'version' | 'minNativeVersion' | 'url' | 'checksum' | 'signature'>,
  publicKeyHex: string
): boolean {
  const pubBytes = hexToBytes(publicKeyHex);
  if (!pubBytes || pubBytes.length !== 32) {
    return false;
  }
  const sigHex = typeof manifest.signature === 'string' ? manifest.signature.trim() : '';
  const sigBytes = hexToBytes(sigHex);
  if (!sigBytes || sigBytes.length !== 64) {
    return false;
  }
  try {
    const payload = buildOtaCanonicalPayload(manifest);
    const msgBytes = new TextEncoder().encode(payload);
    return ed.verify(sigBytes, msgBytes, pubBytes, { zip215: false });
  } catch {
    return false;
  }
}

export function isTrustedOtaDownloadUrl(
  bundleUrl: string,
  allowedPrefixes: readonly string[]
): boolean {
  let parsedBundle: URL;
  try {
    parsedBundle = new URL(bundleUrl);
  } catch {
    return false;
  }

  if (parsedBundle.protocol !== 'https:' || parsedBundle.username || parsedBundle.password) {
    return false;
  }

  // Prevent path traversal tricks before comparing pathname prefix
  const rawPath = parsedBundle.pathname;
  if (rawPath.includes('..') || rawPath.includes('//') || !rawPath.endsWith('.zip')) {
    return false;
  }

  for (const rawPrefix of allowedPrefixes) {
    try {
      const parsedPrefix = new URL(rawPrefix);
      if (parsedPrefix.protocol !== 'https:') continue;
      const normalizedPrefixPath = parsedPrefix.pathname.endsWith('/')
        ? parsedPrefix.pathname
        : `${parsedPrefix.pathname}/`;
      if (
        parsedBundle.origin === parsedPrefix.origin &&
        normalizedPrefixPath.endsWith('/ota/') &&
        rawPath.startsWith(normalizedPrefixPath)
      ) {
        return true;
      }
    } catch {
      continue;
    }
  }

  return false;
}

function parseSemverTuple(raw: string): [number, number, number] {
  const cleaned = raw.trim().replace(/^v/i, '').split(/[+-]/)[0];
  const parts = cleaned.split('.').map((segment) => {
    const parsed = Number.parseInt(segment, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPatch] = parseSemverTuple(a);
  const [bMaj, bMin, bPatch] = parseSemverTuple(b);

  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPatch !== bPatch) return aPatch > bPatch ? 1 : -1;
  return 0;
}

function isValidManifestShape(value: unknown): value is OtaManifest {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.version === 'string' &&
    obj.version.trim().length > 0 &&
    (typeof obj.minNativeVersion === 'string' || typeof obj.minNativeVersion === 'number') &&
    typeof obj.url === 'string' &&
    typeof obj.checksum === 'string'
  );
}

export function evaluateManifest(
  rawManifest: unknown,
  currentWebVersion: string,
  currentNativeVersionCode: string | number,
  options: OtaEvaluationOptions = {}
): OtaEvaluationResult {
  if (!isValidManifestShape(rawManifest)) {
    return { shouldUpdate: false, reason: 'invalid_manifest', manifest: null };
  }

  const manifest: OtaManifest = {
    version: rawManifest.version.trim(),
    minNativeVersion: String(rawManifest.minNativeVersion).trim(),
    url: rawManifest.url.trim(),
    checksum: rawManifest.checksum.trim(),
    signature: typeof rawManifest.signature === 'string' ? rawManifest.signature.trim() : undefined,
    notes: rawManifest.notes
  };

  if (!manifest.url.startsWith('https://')) {
    return { shouldUpdate: false, reason: 'invalid_url', manifest };
  }

  // Enforce Origin & /ota/ Path Allowlist whenever explicitly provided (production always passes OTA_ALLOWED_URL_PREFIXES)
  if (options.allowedUrlPrefixes && options.allowedUrlPrefixes.length > 0) {
    if (!isTrustedOtaDownloadUrl(manifest.url, options.allowedUrlPrefixes)) {
      return { shouldUpdate: false, reason: 'untrusted_origin', manifest };
    }
  }

  if (!manifest.checksum || !SHA256_HEX_REGEX.test(manifest.checksum)) {
    return { shouldUpdate: false, reason: 'missing_checksum', manifest };
  }

  // Strict Ed25519 cryptographic signature check whenever public key is enabled
  const publicKeyHex = (options.publicKeyHex ?? '').trim();
  if (publicKeyHex.length > 0) {
    if (!verifyOtaManifestSignature(manifest, publicKeyHex)) {
      return { shouldUpdate: false, reason: 'invalid_signature', manifest };
    }
  }

  const currentNativeNum = Number.parseInt(String(currentNativeVersionCode), 10);
  const minNativeNum = Number.parseInt(manifest.minNativeVersion, 10);
  if (Number.isFinite(minNativeNum) && Number.isFinite(currentNativeNum) && currentNativeNum < minNativeNum) {
    return { shouldUpdate: false, reason: 'native_upgrade_required', manifest };
  }

  if (compareSemver(manifest.version, currentWebVersion) <= 0) {
    return { shouldUpdate: false, reason: 'up_to_date', manifest };
  }

  return { shouldUpdate: true, reason: 'update_available', manifest };
}

export interface OtaControllerDeps {
  isNativePlatform?: () => boolean;
  manifestUrl?: string;
  allowedUrlPrefixes?: readonly string[];
  publicKeyHex?: string;
  fetcher?: typeof fetch;
  now?: () => number;
  scheduleRetry?: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
}

export class OtaUpdaterController {
  private readonly isNativeFn: () => boolean;
  private readonly manifestUrl: string;
  private readonly allowedUrlPrefixes: readonly string[];
  private readonly publicKeyHex: string;
  private readonly fetcher: typeof fetch;
  private readonly nowFn: () => number;
  private readonly scheduleRetryFn: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;

  private readyNotified = false;
  private checkInFlight = false;
  private updateCompleted = false;
  private failureCount = 0;
  private nextRetryAllowedAtMs = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private onlineListenerRegistered = false;
  private lastI18n: I18nSystem | null = null;

  private pendingBundleId: string | null = null;
  private pendingVersion: string | null = null;
  private bannerEl: HTMLDivElement | null = null;
  private unsubscribeI18n: (() => void) | null = null;
  private appListenerRegistered = false;

  constructor(deps: OtaControllerDeps = {}) {
    this.isNativeFn = deps.isNativePlatform ?? (() => Capacitor.isNativePlatform());
    this.manifestUrl = deps.manifestUrl ?? OTA_MANIFEST_URL;
    this.allowedUrlPrefixes = deps.allowedUrlPrefixes ?? OTA_ALLOWED_URL_PREFIXES;
    this.publicKeyHex = deps.publicKeyHex ?? OTA_PUBLIC_KEY_HEX;
    this.fetcher = deps.fetcher ?? ((input, init) => fetch(input, init));
    this.nowFn = deps.now ?? (() => Date.now());
    this.scheduleRetryFn = deps.scheduleRetry ?? ((fn, delayMs) => setTimeout(fn, delayMs));
  }

  public isCheckInFlight(): boolean {
    return this.checkInFlight;
  }

  public getFailureCount(): number {
    return this.failureCount;
  }

  public getNextRetryDelayMs(): number {
    if (this.failureCount <= 0) return 0;
    const idx = Math.min(this.failureCount - 1, OTA_RETRY_BACKOFF_MS.length - 1);
    return OTA_RETRY_BACKOFF_MS[idx];
  }

  public hasOpenBanner(): boolean {
    return this.bannerEl !== null;
  }

  public notifyReadyOnNativeLaunch(): void {
    if (this.readyNotified || !this.isNativeFn()) {
      return;
    }
    this.readyNotified = true;
    void CapacitorUpdater.notifyAppReady().catch(() => {
      // Defensive: native rollback protection handles any fatal JS startup crash
    });
  }

  public async checkAndStageUpdate(i18n: I18nSystem, bypassBackoff = false): Promise<void> {
    this.lastI18n = i18n;
    if (this.checkInFlight || this.updateCompleted || !this.isNativeFn()) {
      return;
    }
    if (!this.manifestUrl || !this.manifestUrl.startsWith('https://')) {
      return;
    }

    const now = this.nowFn();
    if (!bypassBackoff && now < this.nextRetryAllowedAtMs) {
      return;
    }

    this.registerOnlineReconnectListener();
    this.checkInFlight = true;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = setTimeout(() => controller?.abort(), 8000);

    try {
      const separator = this.manifestUrl.includes('?') ? '&' : '?';
      const resp = await this.fetcher(`${this.manifestUrl}${separator}t=${now}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller?.signal
      });
      if (!resp.ok) {
        this.recordRetryableFailure();
        return;
      }

      const rawManifest: unknown = await resp.json();

      let currentNativeBuild = NATIVE_VERSION;
      let currentWebVersion = APP_VERSION;

      try {
        const appInfo = await App.getInfo();
        if (appInfo.build) currentNativeBuild = appInfo.build;
      } catch {
        // Fallback to NATIVE_VERSION constant
      }

      try {
        const cur = await CapacitorUpdater.current();
        if (cur.bundle.version && cur.bundle.version !== 'builtin') {
          currentWebVersion = cur.bundle.version;
        }
      } catch {
        // Fallback to APP_VERSION
      }

      const evaluation = evaluateManifest(rawManifest, currentWebVersion, currentNativeBuild, {
        allowedUrlPrefixes: this.allowedUrlPrefixes,
        publicKeyHex: this.publicKeyHex
      });

      // Reset failure count after a valid HTTP + JSON check
      this.failureCount = 0;
      this.nextRetryAllowedAtMs = 0;

      if (!evaluation.shouldUpdate || !evaluation.manifest) {
        this.updateCompleted = true;
        return;
      }

      const downloaded = await CapacitorUpdater.download({
        url: evaluation.manifest.url,
        version: evaluation.manifest.version,
        checksum: evaluation.manifest.checksum
      });

      this.pendingBundleId = downloaded.id;
      this.pendingVersion = evaluation.manifest.version;
      this.updateCompleted = true;

      // Stage for automatic activation on background / next launch without disrupting current gameplay
      await CapacitorUpdater.next({ id: downloaded.id });
      this.registerBackgroundApplyHook();
      this.showUpdateReadyBanner(i18n, evaluation.manifest.version);
    } catch {
      // Silent offline/timeout degradation with progressive backoff & online-event recovery
      this.recordRetryableFailure();
    } finally {
      clearTimeout(timeoutId);
      this.checkInFlight = false;
    }
  }

  private recordRetryableFailure(): void {
    this.failureCount += 1;
    const delayMs = this.getNextRetryDelayMs();
    this.nextRetryAllowedAtMs = this.nowFn() + delayMs;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
    }
    this.retryTimer = this.scheduleRetryFn(() => {
      this.retryTimer = null;
      if (this.lastI18n && !this.updateCompleted) {
        void this.checkAndStageUpdate(this.lastI18n, true);
      }
    }, delayMs);
  }

  private registerOnlineReconnectListener(): void {
    if (this.onlineListenerRegistered || typeof window === 'undefined') return;
    this.onlineListenerRegistered = true;
    window.addEventListener('online', this.handleWindowOnline);
  }

  private readonly handleWindowOnline = (): void => {
    if (this.updateCompleted || !this.lastI18n) return;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.nextRetryAllowedAtMs = 0;
    void this.checkAndStageUpdate(this.lastI18n, true);
  };

  private registerBackgroundApplyHook(): void {
    if (this.appListenerRegistered || !this.isNativeFn()) return;
    this.appListenerRegistered = true;

    void App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive && this.pendingBundleId) {
        void CapacitorUpdater.next({ id: this.pendingBundleId }).catch(() => {
          // Ignore if already staged
        });
      }
    });
  }

  private showUpdateReadyBanner(i18n: I18nSystem, version: string): void {
    if (typeof document === 'undefined') return;
    const host = document.getElementById('stage-frame') ?? document.body;
    if (!host) return;

    this.dismissBanner();

    const banner = document.createElement('div');
    banner.id = 'kol-ota-banner';
    banner.className = 'kol-ota-banner';
    banner.setAttribute('role', 'status');

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.id = 'btn-ota-apply';
    applyBtn.className = 'kol-ota-apply-btn';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-ota-dismiss';
    closeBtn.className = 'kol-ota-close-btn';
    closeBtn.textContent = '✕';

    const updateTexts = () => {
      applyBtn.textContent = i18n.t({
        ar: `يتوفر تحديث جديد (v${version}) — اضغط للتطبيق`,
        en: `Update ready (v${version}) — Tap to apply`
      });
      closeBtn.setAttribute('aria-label', i18n.label('close'));
    };

    applyBtn.addEventListener('click', () => {
      const id = this.pendingBundleId;
      if (!id) return;
      this.dismissBanner();
      void CapacitorUpdater.set({ id }).catch(() => {
        // Fallback: next() already staged this bundle for next launch
      });
    });

    closeBtn.addEventListener('click', () => {
      this.dismissBanner();
    });

    updateTexts();
    this.unsubscribeI18n = i18n.subscribe(updateTexts);

    banner.append(applyBtn, closeBtn);
    host.append(banner);
    this.bannerEl = banner;
  }

  public dismissBanner(): void {
    if (this.unsubscribeI18n) {
      this.unsubscribeI18n();
      this.unsubscribeI18n = null;
    }
    this.bannerEl?.remove();
    this.bannerEl = null;
  }

  public getPendingVersion(): string | null {
    return this.pendingVersion;
  }
}
