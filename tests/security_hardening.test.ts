import { describe, expect, it, vi } from 'vitest';
import { ProceduralAudio } from '../src/audio/ProceduralAudio';
import { createDefaultVitals, SAVE_STORAGE_KEY } from '../src/config/balance';
import { deriveAllowedOtaPrefix } from '../src/config/release';
import { decideBackAction } from '../src/core/BackButtonHandler';
import { I18nSystem } from '../src/core/I18nSystem';
import {
  buildOtaCanonicalPayload,
  deriveOtaPublicKeyHex,
  evaluateManifest,
  OtaUpdaterController,
  signOtaCanonicalPayload
} from '../src/core/OtaUpdater';
import { MAX_OFFLINE_RECOVERY_HOURS, PrincessVitalsSystem } from '../src/core/PrincessVitalsSystem';
import { SaveSystem } from '../src/core/SaveSystem';
import { BoardModel } from '../src/systems/match3/BoardModel';
import { WeightedSpawner } from '../src/systems/match3/WeightedSpawner';
import type { StorageLike } from '../src/types/gameTypes';

const ALL_SRC_RAW = import.meta.glob('../src/**/*.{ts,tsx,js}', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

const CONFIG_RAW = import.meta.glob(
  [
    '../index.html',
    '../capacitor.config.ts',
    '../android/app/src/main/AndroidManifest.xml',
    '../android/app/build.gradle',
    '../android/app/src/main/assets/capacitor.config.json'
  ],
  {
    query: '?raw',
    import: 'default',
    eager: true
  }
) as Record<string, string>;

function makeMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => (store.has(k) ? (store.get(k) ?? null) : null),
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    }
  };
}

describe('Security & Stability Hardening Pass (All 13 Technical & Security Fixes)', () => {
  it('1 & 2. OTA Hardening: enforces HTTPS origin + /ota/ allowlist, verifies Ed25519 signatures, and recovers after network failure with backoff', async () => {
    const trustedPrefix = deriveAllowedOtaPrefix(
      'https://abdelrahmanshams200214-max.github.io/kingdom-of-light/ota/latest.json'
    );
    expect(trustedPrefix).toBe('https://abdelrahmanshams200214-max.github.io/kingdom-of-light/ota/');

    const privKeyHex = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
    const pubKeyHex = deriveOtaPublicKeyHex(privKeyHex);
    const checksum = 'b'.repeat(64);
    const trustedUrl =
      'https://abdelrahmanshams200214-max.github.io/kingdom-of-light/ota/bundle-0.2.0.zip';

    // Reject untrusted domain
    const evilDomain = evaluateManifest(
      {
        version: '0.2.0',
        minNativeVersion: '1',
        url: 'https://attacker.github.io/kingdom-of-light/ota/bundle-0.2.0.zip',
        checksum
      },
      '0.1.0',
      '1',
      { allowedUrlPrefixes: [trustedPrefix!] }
    );
    expect(evilDomain.shouldUpdate).toBe(false);
    expect(evilDomain.reason).toBe('untrusted_origin');

    // Reject wrong path or path traversal on same origin
    const evilPath = evaluateManifest(
      {
        version: '0.2.0',
        minNativeVersion: '1',
        url: 'https://abdelrahmanshams200214-max.github.io/other-repo/ota/bundle-0.2.0.zip',
        checksum
      },
      '0.1.0',
      '1',
      { allowedUrlPrefixes: [trustedPrefix!] }
    );
    expect(evilPath.shouldUpdate).toBe(false);
    expect(evilPath.reason).toBe('untrusted_origin');

    // Reject missing or tampered Ed25519 signature when publicKeyHex is enabled
    const missingSig = evaluateManifest(
      { version: '0.2.0', minNativeVersion: '1', url: trustedUrl, checksum },
      '0.1.0',
      '1',
      { allowedUrlPrefixes: [trustedPrefix!], publicKeyHex: pubKeyHex }
    );
    expect(missingSig.shouldUpdate).toBe(false);
    expect(missingSig.reason).toBe('invalid_signature');

    const canonical = buildOtaCanonicalPayload({
      version: '0.2.0',
      minNativeVersion: '1',
      url: trustedUrl,
      checksum
    });
    const validSig = signOtaCanonicalPayload(canonical, privKeyHex);

    // Tampered version after signing must be rejected!
    const tamperedSig = evaluateManifest(
      {
        version: '0.2.1',
        minNativeVersion: '1',
        url: trustedUrl,
        checksum,
        signature: validSig
      },
      '0.1.0',
      '1',
      { allowedUrlPrefixes: [trustedPrefix!], publicKeyHex: pubKeyHex }
    );
    expect(tamperedSig.shouldUpdate).toBe(false);
    expect(tamperedSig.reason).toBe('invalid_signature');

    // Valid Ed25519 signature + trusted origin + valid checksum -> accepted!
    const accepted = evaluateManifest(
      {
        version: '0.2.0',
        minNativeVersion: '1',
        url: trustedUrl,
        checksum,
        signature: validSig
      },
      '0.1.0',
      '1',
      { allowedUrlPrefixes: [trustedPrefix!], publicKeyHex: pubKeyHex }
    );
    expect(accepted.shouldUpdate).toBe(true);
    expect(accepted.reason).toBe('update_available');

    // Network failure resets checkInFlight and applies progressive backoff (30s -> 60s -> 120s)
    let fakeNow = 1_000_000;
    let callCount = 0;
    const scheduledDelays: number[] = [];
    const controller = new OtaUpdaterController({
      isNativePlatform: () => true,
      manifestUrl: 'https://abdelrahmanshams200214-max.github.io/kingdom-of-light/ota/latest.json',
      allowedUrlPrefixes: [trustedPrefix!],
      now: () => fakeNow,
      scheduleRetry: (_fn, delayMs) => {
        scheduledDelays.push(delayMs);
        return setTimeout(() => {}, 999_999);
      },
      fetcher: (async () => {
        callCount += 1;
        if (callCount <= 3) {
          throw new Error('Offline');
        }
        return new Response(
          JSON.stringify({
            version: '0.1.0',
            minNativeVersion: '1',
            url: 'https://abdelrahmanshams200214-max.github.io/kingdom-of-light/ota/bundle-0.1.0.zip',
            checksum
          }),
          { status: 200 }
        );
      }) as typeof fetch
    });

    const i18n = new I18nSystem('ar', false);
    await controller.checkAndStageUpdate(i18n);
    expect(controller.isCheckInFlight()).toBe(false);
    expect(controller.getFailureCount()).toBe(1);
    expect(scheduledDelays[0]).toBe(30_000);

    // Advance clock past 30s backoff -> 2nd failure escalates to 60s
    fakeNow += 31_000;
    await controller.checkAndStageUpdate(i18n);
    expect(controller.getFailureCount()).toBe(2);
    expect(scheduledDelays[1]).toBe(60_000);

    // Advance clock past 60s -> 3rd failure escalates to 120s
    fakeNow += 61_000;
    await controller.checkAndStageUpdate(i18n);
    expect(controller.getFailureCount()).toBe(3);
    expect(scheduledDelays[2]).toBe(120_000);

    // Reconnect bypasses backoff immediately and succeeds!
    await controller.checkAndStageUpdate(i18n, true);
    expect(controller.getFailureCount()).toBe(0);
    expect(callCount).toBe(4);
  });

  it('3a & 9. SaveSystem: signs integrity envelope, detects tampering, migrates legacy unwrapped saves once, and exposes hasExistingSave()', () => {
    const storage = makeMemoryStorage();
    const saveSys = new SaveSystem(storage);
    const now = 1_760_000_000_000;

    expect(saveSys.hasExistingSave()).toBe(false);

    const state = saveSys.load(now);
    state.vitals.elixirs = 2;
    state.narrative.knowledge = 44;
    state.settings.reducedMotion = false;
    expect(saveSys.save(state)).toBe(true);
    expect(saveSys.hasExistingSave()).toBe(true);

    const rawStored = storage.getItem(SAVE_STORAGE_KEY)!;
    const parsedEnvelope = JSON.parse(rawStored) as { v: number; sig: string; payload: unknown };
    expect(parsedEnvelope.v).toBe(1);
    expect(parsedEnvelope.sig).toMatch(/^[a-f0-9]{32}$/);

    // Tamper with payload inside localStorage without updating sig -> rejected back to defaults!
    const tamperedRaw = rawStored.replace('"elixirs":2', '"elixirs":99');
    storage.setItem(SAVE_STORAGE_KEY, tamperedRaw);
    const afterTamper = saveSys.load(now + 1000);
    expect(afterTamper.vitals.elixirs).toBe(3); // default elixirsStart = 3
    expect(afterTamper.narrative.knowledge).toBe(0);

    // Legacy unwrapped save migration: preserves existing player's progress & upgrades storage to envelope!
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: '2.2.0',
        language: 'en',
        currentWorldId: 3,
        currentLevelId: 'w3_l2',
        unlockedLevelIds: ['w1_l1', 'w3_l2'],
        vitals: { hp: 58, maxHp: 100, mana: 72, maxMana: 100, fatigue: 33, maxFatigue: 100, elixirs: 1, lastSessionAt: now },
        narrative: { soul: 64, sanity: 70, knowledge: 52, deaths: 2, forbiddenMerges: 1, mercyChoices: 2, leaveChoices: 0, motherEchoUsed: false },
        settings: { mutedSfx: false, mutedMusic: false, reducedMotion: false },
        curseTriggered: true
      })
    );

    const migrated = saveSys.load(now + 2000);
    expect(migrated.language).toBe('en');
    expect(migrated.currentWorldId).toBe(3);
    expect(migrated.currentLevelId).toBe('w3_l2');
    expect(migrated.vitals.hp).toBe(58);
    expect(migrated.narrative.knowledge).toBe(52);

    const upgradedInStorage = JSON.parse(storage.getItem(SAVE_STORAGE_KEY)!) as { v: number; sig: string };
    expect(upgradedInStorage.v).toBe(1);
    expect(typeof upgradedInStorage.sig).toBe('string');
  });

  it('3b. PrincessVitalsSystem: blocks backward clock manipulation, caps forward jump at 48h, and supports Dev Lab bypassClockGuard', () => {
    const t0 = 1_760_000_000_000;
    const state = createDefaultVitals(t0);
    state.hp = 30;
    state.mana = 10;
    state.fatigue = 80;
    state.maxSeenWallClockMs = t0 + 10 * 3_600_000; // Player previously seen at t0 + 10h

    const vitals = new PrincessVitalsSystem(state);

    // Roll clock backward behind maxSeenWallClockMs -> 0 recovery!
    const rollbackRes = vitals.applyOfflineRecovery(t0 + 5 * 3_600_000);
    expect(rollbackRes.deltaHours).toBe(0);
    expect(rollbackRes.hpRecovered).toBe(0);
    expect(rollbackRes.clockRollbackDetected).toBe(true);
    expect(vitals.getState().hp).toBe(30);

    // Jump clock +10 years ahead -> strictly capped at MAX_OFFLINE_RECOVERY_HOURS (48h)!
    state.hp = 20;
    state.fatigue = 100;
    const tenYearsMs = t0 + 10 * 365 * 24 * 3_600_000;
    const cappedRes = vitals.applyOfflineRecovery(tenYearsMs);
    expect(cappedRes.deltaHours).toBe(MAX_OFFLINE_RECOVERY_HOURS);
    expect(vitals.getState().hp).toBe(92); // 20 + 48 * 1.5 = 92 (NOT 100!)

    // Dev Lab +24h simulation with bypassClockGuard works even after tenYearsMs!
    state.hp = 35;
    state.fatigue = 90;
    state.lastSessionAt = t0;
    const devRes = vitals.applyOfflineRecovery(t0 + 24 * 3_600_000, { bypassClockGuard: true });
    expect(devRes.deltaHours).toBe(24);
    expect(vitals.getState().hp).toBe(71);
    expect(vitals.getState().fatigue).toBe(30);
  });

  it('7. BackButtonHandler: enforces Modal -> Pause -> WorldMap -> Title -> Double-press Exit priority', () => {
    const initial = { lastTitleBackPressMs: 0 };

    // 1. Open modal always closes first regardless of scene
    expect(
      decideBackAction({ activeScene: 'Match3Scene', hasOpenModal: true, isPaused: false }, initial, 1000).action
    ).toBe('close_modal');

    // 2. Playing Match3 or MiniGame -> pauses first; paused -> returns to WorldMapScene
    expect(
      decideBackAction({ activeScene: 'Match3Scene', hasOpenModal: false, isPaused: false }, initial, 1000).action
    ).toBe('pause_game');
    expect(
      decideBackAction({ activeScene: 'Match3Scene', hasOpenModal: false, isPaused: true }, initial, 1000).action
    ).toBe('go_world_map');
    expect(
      decideBackAction({ activeScene: 'MiniGame', hasOpenModal: false, isPaused: false }, initial, 1000).action
    ).toBe('pause_game');
    expect(
      decideBackAction({ activeScene: 'MiniGame', hasOpenModal: false, isPaused: true }, initial, 1000).action
    ).toBe('go_world_map');

    // 3. WorldMapScene / EndingScene -> TitleScene
    expect(
      decideBackAction({ activeScene: 'WorldMapScene', hasOpenModal: false, isPaused: false }, initial, 1000).action
    ).toBe('go_title');
    expect(
      decideBackAction({ activeScene: 'EndingScene', hasOpenModal: false, isPaused: false }, initial, 1000).action
    ).toBe('go_title');

    // 4. TitleScene double-press within 2000ms
    const firstPress = decideBackAction(
      { activeScene: 'TitleScene', hasOpenModal: false, isPaused: false },
      initial,
      5000
    );
    expect(firstPress.action).toBe('show_exit_toast');

    // Too late (after 2500ms) -> shows toast again instead of exiting
    const expiredSecond = decideBackAction(
      { activeScene: 'TitleScene', hasOpenModal: false, isPaused: false },
      firstPress.nextState,
      7500
    );
    expect(expiredSecond.action).toBe('show_exit_toast');

    // Within 2000ms (e.g. +1200ms) -> exits app!
    const fastSecond = decideBackAction(
      { activeScene: 'TitleScene', hasOpenModal: false, isPaused: false },
      expiredSecond.nextState,
      8700
    );
    expect(fastSecond.action).toBe('exit_app');
  });

  it('8. ProceduralAudio: destroy() closes AudioContext cleanly once without leaking', async () => {
    const closeSpy = vi.fn().mockResolvedValue(undefined);
    const fakeCtx = {
      state: 'running',
      close: closeSpy
    };

    const audio = new ProceduralAudio({ mutedSfx: false, mutedMusic: true });
    (audio as unknown as { ctx: unknown }).ctx = fakeCtx;
    expect(audio.hasActiveContext()).toBe(true);

    await audio.destroy();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(audio.hasActiveContext()).toBe(false);

    // Calling destroy() a second time is a safe no-op
    await audio.destroy();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('11. BoardModel.smartShuffle: finds I-gap / vertical patterns around locks WITHOUT overwriting special pieces, and returns false honestly when impossible', () => {
    const spawner = new WeightedSpawner({
      seed: 42,
      allowedElements: ['LIGHT', 'EARTH', 'WATER', 'FIRE']
    });
    const board = new BoardModel(spawner, { rows: 8, cols: 8 });

    // Lock almost the entire board EXCEPT 4 inline horizontal cells on row 7: (7,0), (7,1), (7,2), (7,3)
    // AND place a protected special piece at (7,4) unlocked so we verify it is NEVER overwritten!
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board.setPieceForTest(r, c, (r + c) % 2 === 0 ? 'LIGHT' : 'EARTH', 'none');
        board.setObstacleForTest(r, c, 'lock');
      }
    }

    // Unlock ONLY (7,0)..(7,3) for an inline I-gap pattern (X X _ X), plus (7,4) holding a special piece of same element so it isn't a combo
    for (let c = 0; c <= 3; c++) {
      board.setObstacleForTest(7, c, 'none');
    }
    board.setPieceForTest(7, 0, 'WATER', 'none');
    board.setPieceForTest(7, 1, 'FIRE', 'none');
    board.setPieceForTest(7, 2, 'WATER', 'none');
    board.setPieceForTest(7, 3, 'FIRE', 'none');

    // Place a precious wrapped special piece at (0, 0) unlocked (isolated by locks so it can't swap, yet movable in shuffle pool!)
    board.setObstacleForTest(0, 0, 'none');
    board.setPieceForTest(0, 0, 'SHADOW', 'wrapped');

    const shuffled = board.smartShuffle();
    expect(shuffled).toBe(true);
    expect(board.findValidMoves().length).toBeGreaterThanOrEqual(1);

    // Special piece ('wrapped') MUST still exist on one of the unlocked cells — never deleted/overwritten!
    const unlockedSpecials = [0, 1, 2, 3].map((c) => board.getCell(7, c)!.piece!).concat([board.getCell(0, 0)!.piece!]);
    expect(unlockedSpecials.some((p) => p.special === 'wrapped')).toBe(true);

    // Now lock EVERY cell except 3 isolated corners -> impossible to form any 1-swap match-3 -> must return false honestly!
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board.setObstacleForTest(r, c, 'lock');
      }
    }
    board.setObstacleForTest(0, 0, 'none');
    board.setObstacleForTest(0, 7, 'none');
    board.setObstacleForTest(7, 0, 'none');
    board.setPieceForTest(0, 0, 'LIGHT', 'none');
    board.setPieceForTest(0, 7, 'EARTH', 'none');
    board.setPieceForTest(7, 0, 'WATER', 'none');

    expect(board.smartShuffle()).toBe(false);
  });

  it('4, 5, 6 & 1. Static Security Audit: 0 innerHTML in src/, 0 external Google Fonts, strict CSP, boolean autoUpdate:false, and allowBackup="false"', () => {
    const srcEntries = Object.entries(ALL_SRC_RAW);
    expect(srcEntries.length).toBeGreaterThanOrEqual(25);

    const innerHtmlSites: string[] = [];
    for (const [filePath, content] of srcEntries) {
      if (/\binnerHTML\b/.test(content)) {
        innerHtmlSites.push(filePath);
      }
    }
    expect(innerHtmlSites).toEqual([]);

    const indexHtml = CONFIG_RAW['../index.html'];
    expect(indexHtml).toBeDefined();
    expect(indexHtml).not.toContain('fonts.googleapis.com');
    expect(indexHtml).not.toContain('fonts.gstatic.com');
    expect(indexHtml).toContain('http-equiv="Content-Security-Policy"');
    expect(indexHtml).not.toContain('unsafe-eval');

    const capConfigTs = CONFIG_RAW['../capacitor.config.ts'];
    expect(capConfigTs).toBeDefined();
    expect(capConfigTs).toContain('autoUpdate: false');
    expect(capConfigTs).not.toContain("autoUpdate: 'off'");

    const capConfigJsonRaw = CONFIG_RAW['../android/app/src/main/assets/capacitor.config.json'];
    if (capConfigJsonRaw) {
      const capJson = JSON.parse(capConfigJsonRaw) as {
        plugins?: { CapacitorUpdater?: { autoUpdate?: unknown } };
      };
      expect(capJson.plugins?.CapacitorUpdater?.autoUpdate).toBe(false);
      expect(typeof capJson.plugins?.CapacitorUpdater?.autoUpdate).toBe('boolean');
    }

    const manifestXml = CONFIG_RAW['../android/app/src/main/AndroidManifest.xml'];
    expect(manifestXml).toBeDefined();
    expect(manifestXml).toContain('android:allowBackup="false"');
    expect(manifestXml).toContain('android:fullBackupContent="false"');
    expect(manifestXml).toContain('android.permission.FOREGROUND_SERVICE');
    expect(manifestXml).toContain('tools:node="remove"');

    const buildGradle = CONFIG_RAW['../android/app/build.gradle'];
    expect(buildGradle).toBeDefined();
    expect(buildGradle).toContain('debuggable false');
  });
});
