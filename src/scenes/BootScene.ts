import Phaser from 'phaser';
import { ProceduralAudio } from '../audio/ProceduralAudio';
import { getWorldConfig, REGISTRY_SERVICES_KEY } from '../config/balance';
import { I18nSystem } from '../core/I18nSystem';
import { OtaUpdaterController } from '../core/OtaUpdater';
import { PrincessVitalsSystem, type OfflineRecoveryResult } from '../core/PrincessVitalsSystem';
import { SaveSystem } from '../core/SaveSystem';
import { SpellLogSystem } from '../core/SpellLogSystem';
import { StorySystem } from '../core/StorySystem';
import { ProceduralAssets } from '../renderer/ProceduralAssets';
import type { GameSaveData } from '../types/gameTypes';

export interface GameRuntimeServices {
  saveSystem: SaveSystem;
  saveData: GameSaveData;
  i18n: I18nSystem;
  vitals: PrincessVitalsSystem;
  story: StorySystem;
  spellLog: SpellLogSystem;
  audio: ProceduralAudio;
  otaUpdater: OtaUpdaterController;
  offlineRecovery: OfflineRecoveryResult;
}

export { REGISTRY_SERVICES_KEY };

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  public create(): void {
    const existing = this.game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices | undefined;
    const otaUpdater = existing?.otaUpdater ?? new OtaUpdaterController();
    // Mandatory Capgo rollback protection: confirm JS bundle started cleanly on native launches
    otaUpdater.notifyReadyOnNativeLaunch();

    const saveSystem = new SaveSystem();
    const hadExistingSave = saveSystem.hasExistingSave();
    const nowMs = Date.now();
    const saveData = saveSystem.load(nowMs);

    // Respect OS prefers-reduced-motion ONLY on first launch (when no user save existed yet)
    if (
      !hadExistingSave &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      saveData.settings.reducedMotion = true;
    }
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.reducedMotion = saveData.settings.reducedMotion
        ? 'true'
        : 'false';
    }

    // Apply cross-session offline recovery before persisting
    const vitals = new PrincessVitalsSystem(saveData.vitals);
    const offlineRecovery = vitals.applyOfflineRecovery(nowMs);
    saveSystem.save(saveData);

    const i18n = new I18nSystem(saveData.language, true);
    const story = new StorySystem(saveData.narrative);
    const spellLog = new SpellLogSystem(saveData.spellLog, saveData.insightBonusClaimed);

    // Reuse existing AudioContext across Reset Save / BootScene restarts to avoid hitting WebView limits
    const audio = existing?.audio ?? new ProceduralAudio(saveData.settings);
    audio.stopAll();
    audio.setMuteSfx(saveData.settings.mutedSfx);
    audio.setMuteMusic(saveData.settings.mutedMusic);

    const worldCfg = getWorldConfig(saveData.currentWorldId);
    if (story.isPermanentDeath()) {
      audio.setMusicMode('wind_empty', 1.0, 0);
    } else if (saveData.curseTriggered) {
      audio.setMusicMode('cursed_minor', worldCfg.audio.tempoMultiplier, Math.max(0.2, worldCfg.audio.droneVolume));
    } else {
      audio.setMusicMode(worldCfg.audio.mode, worldCfg.audio.tempoMultiplier, worldCfg.audio.droneVolume);
    }

    // Generate all crisp pixel-art textures procedurally
    ProceduralAssets.generateAll(this);

    const services: GameRuntimeServices = {
      saveSystem,
      saveData,
      i18n,
      vitals,
      story,
      spellLog,
      audio,
      otaUpdater,
      offlineRecovery
    };

    this.game.registry.set(REGISTRY_SERVICES_KEY, services);
    this.scene.start('TitleScene');
  }
}
