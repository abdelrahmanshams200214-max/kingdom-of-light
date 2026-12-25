import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { APP_VERSION, NATIVE_VERSION, OTA_MANIFEST_URL } from '../config/release';
import type { LocalizedText } from '../types/gameTypes';
import type { I18nSystem } from './I18nSystem';

export interface OtaManifest {
  version: string;
  minNativeVersion: string;
  url: string;
  checksum: string;
  notes?: LocalizedText;
}

export type OtaRejectReason =
  | 'invalid_manifest'
  | 'invalid_url'
  | 'missing_checksum'
  | 'native_upgrade_required'
  | 'up_to_date';

export interface OtaEvaluationResult {
  shouldUpdate: boolean;
  reason: OtaRejectReason | 'update_available';
  manifest: OtaManifest | null;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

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
  currentNativeVersionCode: string | number
): OtaEvaluationResult {
  if (!isValidManifestShape(rawManifest)) {
    return { shouldUpdate: false, reason: 'invalid_manifest', manifest: null };
  }

  const manifest: OtaManifest = {
    version: rawManifest.version.trim(),
    minNativeVersion: String(rawManifest.minNativeVersion).trim(),
    url: rawManifest.url.trim(),
    checksum: rawManifest.checksum.trim(),
    notes: rawManifest.notes
  };

  if (!manifest.url.startsWith('https://')) {
    return { shouldUpdate: false, reason: 'invalid_url', manifest };
  }

  if (!manifest.checksum || !SHA256_HEX_REGEX.test(manifest.checksum)) {
    return { shouldUpdate: false, reason: 'missing_checksum', manifest };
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

export class OtaUpdaterController {
  private readyNotified = false;
  private checkStarted = false;
  private pendingBundleId: string | null = null;
  private pendingVersion: string | null = null;
  private bannerEl: HTMLDivElement | null = null;
  private unsubscribeI18n: (() => void) | null = null;
  private appListenerRegistered = false;

  public notifyReadyOnNativeLaunch(): void {
    if (this.readyNotified || !Capacitor.isNativePlatform()) {
      return;
    }
    this.readyNotified = true;
    void CapacitorUpdater.notifyAppReady().catch(() => {
      // Defensive: native rollback protection handles any fatal JS startup crash
    });
  }

  public async checkAndStageUpdate(i18n: I18nSystem): Promise<void> {
    if (this.checkStarted || !Capacitor.isNativePlatform()) {
      return;
    }
    if (!OTA_MANIFEST_URL || !OTA_MANIFEST_URL.startsWith('https://')) {
      return;
    }
    this.checkStarted = true;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = setTimeout(() => controller?.abort(), 8000);

    try {
      const separator = OTA_MANIFEST_URL.includes('?') ? '&' : '?';
      const resp = await fetch(`${OTA_MANIFEST_URL}${separator}t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller?.signal
      });
      if (!resp.ok) return;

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

      const evaluation = evaluateManifest(rawManifest, currentWebVersion, currentNativeBuild);
      if (!evaluation.shouldUpdate || !evaluation.manifest) {
        return;
      }

      const downloaded = await CapacitorUpdater.download({
        url: evaluation.manifest.url,
        version: evaluation.manifest.version,
        checksum: evaluation.manifest.checksum
      });

      this.pendingBundleId = downloaded.id;
      this.pendingVersion = evaluation.manifest.version;

      // Stage for automatic activation on background / next launch without disrupting current gameplay
      await CapacitorUpdater.next({ id: downloaded.id });
      this.registerBackgroundApplyHook();
      this.showUpdateReadyBanner(i18n, evaluation.manifest.version);
    } catch {
      // Silent offline/timeout degradation: player continues playing uninterrupted
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private registerBackgroundApplyHook(): void {
    if (this.appListenerRegistered || !Capacitor.isNativePlatform()) return;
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
