import Phaser from 'phaser';
import {
  ELEMENTS,
  GAME_CENTER_X,
  GAME_DATA,
  GAME_HEIGHT,
  GAME_WIDTH,
  getWorldConfig,
  LIVE_LINES,
  STORY_DIALOGUES
} from '../config/balance';
import { ELEMENT_TEXTURE_KEY, PORTRAIT_TEXTURE_KEY } from '../renderer/ProceduralAssets';
import type { LocalizedText } from '../types/gameTypes';
import { REGISTRY_SERVICES_KEY, type GameRuntimeServices } from './BootScene';

interface DriftingMote {
  sprite: Phaser.GameObjects.Image;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  baseX: number;
  phase: number;
}

const TITLE_SUBTITLE: LocalizedText = {
  ar: 'أكبر إمبراطورية في العالم',
  en: 'The Greatest Empire in the World'
};

const TITLE_CURSED_SUBTITLE: LocalizedText = {
  ar: 'تحت الطلاء الوردي... يئنّ الختم القديم',
  en: 'Beneath the rosy paint... the ancient seal groans'
};

const START_PHASE3_NOTICE: LocalizedText = {
  ar: 'النواة جاهزة! لوحة اللعب التفاعلية ومذبح الرون المزدوج ستُفتح هنا في المرحلة 3.',
  en: 'Core foundation ready! The interactive board & 2-Rune Altar connect here in Milestone 3.'
};

export class TitleScene extends Phaser.Scene {
  private services!: GameRuntimeServices;
  private magicCircle?: Phaser.GameObjects.Image;
  private portraitSprite?: Phaser.GameObjects.Image;
  private runeSprites: Phaser.GameObjects.Image[] = [];
  private motes: DriftingMote[] = [];
  private elapsedSec = 0;

  private unsubscribeI18n: (() => void) | null = null;
  private overlayRoot: HTMLElement | null = null;
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeToastMessage: LocalizedText = START_PHASE3_NOTICE;

  private langBtn: HTMLButtonElement | null = null;
  private muteBtn: HTMLButtonElement | null = null;
  private titleEl: HTMLHeadingElement | null = null;
  private subtitleEl: HTMLParagraphElement | null = null;
  private speechEl: HTMLDivElement | null = null;
  private startBtn: HTMLButtonElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private hpLabelEl: HTMLSpanElement | null = null;
  private manaLabelEl: HTMLSpanElement | null = null;
  private fatigueLabelEl: HTMLSpanElement | null = null;

  constructor() {
    super({ key: 'TitleScene' });
  }

  public create(): void {
    this.services = this.game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices;
    this.elapsedSec = 0;
    this.runeSprites = [];
    this.motes = [];

    const { saveData, story, vitals } = this.services;
    const isCursed = saveData.curseTriggered || story.isPermanentDeath();
    const world = getWorldConfig(saveData.currentWorldId);

    // 1. Background fill
    const bgHex = story.isPermanentDeath()
      ? '#141414'
      : isCursed
        ? world.palette.bg
        : '#FCE7F3';
    this.cameras.main.setBackgroundColor(bgHex);

    // Subtle atmospheric vignette frame on canvas
    const bgDeco = this.add.graphics();
    bgDeco.lineStyle(2, isCursed ? 0x78350f : 0xf9a8d4, isCursed ? 0.5 : 0.65);
    bgDeco.strokeRect(10, 10, GAME_WIDTH - 20, GAME_HEIGHT - 20);
    bgDeco.lineStyle(1, isCursed ? 0xbe123c : 0xf472b6, 0.3);
    bgDeco.strokeRect(15, 15, GAME_WIDTH - 30, GAME_HEIGHT - 30);

    // 2. Drifting petals or ash flakes
    this.createAmbientMotes(isCursed);

    // 3. Slowly rotating Runic Magic Circle behind portrait
    this.magicCircle = this.add
      .image(GAME_CENTER_X, 248, 'magic_circle')
      .setScale(0.76)
      .setAlpha(isCursed ? 0.42 : 0.34)
      .setTint(isCursed ? 0xbe123c : 0xdb2777);

    // 4. Crisp Princess Portrait (64×64 scaled at clean integer 2x = 128×128)
    const portraitKey = story.getPortraitKey({
      curseTriggered: saveData.curseTriggered,
      fatigue: vitals.getState().fatigue,
      hp: vitals.getState().hp
    });
    this.portraitSprite = this.add
      .image(GAME_CENTER_X, 248, PORTRAIT_TEXTURE_KEY[portraitKey])
      .setScale(2);

    // 5. Crisp showcase of all 6 Runic Shapes (32×32) centered across x=180
    const showcaseY = 392;
    const spacing = 52;
    const startX = GAME_CENTER_X - ((ELEMENTS.length - 1) * spacing) / 2;

    const stripBg = this.add.graphics();
    stripBg.fillStyle(isCursed ? 0x18181b : 0xfff1f2, isCursed ? 0.8 : 0.82);
    stripBg.fillRoundedRect(18, showcaseY - 26, GAME_WIDTH - 36, 52, 10);
    stripBg.lineStyle(1.5, isCursed ? 0xb45309 : 0xf472b6, 0.55);
    stripBg.strokeRoundedRect(18, showcaseY - 26, GAME_WIDTH - 36, 52, 10);

    ELEMENTS.forEach((el, index) => {
      const sprite = this.add
        .image(Math.round(startX + index * spacing), showcaseY, ELEMENT_TEXTURE_KEY[el.id])
        .setScale(1);
      this.runeSprites.push(sprite);
    });

    // 6. Lightweight bilingual DOM overlay
    this.mountDomOverlay(isCursed);

    this.unsubscribeI18n = this.services.i18n.subscribe(() => {
      this.refreshLocalizedTexts();
    });
    this.refreshLocalizedTexts();

    // Non-blocking OTA check (native Android only; silent no-op on web)
    void this.services.otaUpdater.checkAndStageUpdate(this.services.i18n);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);
  }

  public update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);
    this.elapsedSec += dt;

    const reducedMotion = this.services.saveData.settings.reducedMotion;
    if (reducedMotion) {
      return;
    }

    if (this.magicCircle) {
      this.magicCircle.rotation += 0.14 * dt;
    }

    // Subtle integer-snapped float for rune showcase
    for (let i = 0; i < this.runeSprites.length; i++) {
      const s = this.runeSprites[i];
      s.y = Math.round(392 + Math.sin(this.elapsedSec * 2.1 + i * 0.85) * 2.5);
    }

    if (this.portraitSprite) {
      this.portraitSprite.y = Math.round(248 + Math.sin(this.elapsedSec * 1.4) * 1.5);
    }

    for (const mote of this.motes) {
      mote.sprite.y += mote.speedY * dt;
      mote.sprite.x = mote.baseX + Math.sin(this.elapsedSec * mote.swayFreq + mote.phase) * mote.swayAmp;
      if (mote.sprite.y > GAME_HEIGHT + 12) {
        mote.sprite.y = -10;
        mote.baseX = Phaser.Math.Between(24, GAME_WIDTH - 24);
      }
    }
  }

  private createAmbientMotes(isCursed: boolean): void {
    const reducedMotion = this.services.saveData.settings.reducedMotion;
    const count = reducedMotion ? 6 : 14;
    const textureKey = isCursed ? 'ash_flake' : 'petal_pink';

    for (let i = 0; i < count; i++) {
      const baseX = Phaser.Math.Between(22, GAME_WIDTH - 22);
      const y = Phaser.Math.Between(20, GAME_HEIGHT - 20);
      const sprite = this.add
        .image(baseX, y, textureKey)
        .setAlpha(isCursed ? 0.55 : 0.72)
        .setScale(i % 2 === 0 ? 1 : 1.5);
      this.motes.push({
        sprite,
        speedY: Phaser.Math.Between(14, 30),
        swayAmp: Phaser.Math.Between(8, 18),
        swayFreq: 0.7 + (i % 4) * 0.25,
        baseX,
        phase: i * 0.9
      });
    }
  }

  private mountDomOverlay(isCursed: boolean): void {
    const overlay = document.getElementById('ui-overlay');
    if (!overlay) return;

    this.overlayRoot = overlay;
    overlay.replaceChildren();
    overlay.dataset.theme = isCursed ? 'cursed' : 'innocent';

    // Top bar + Hero title wrapper
    const topSection = document.createElement('div');

    const topBar = document.createElement('div');
    topBar.className = 'kol-top-bar';

    const langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.id = 'btn-lang-toggle';
    langBtn.className = 'kol-icon-btn kol-interactive';
    langBtn.addEventListener('click', this.onLanguageToggle);
    this.langBtn = langBtn;

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.id = 'btn-mute-toggle';
    muteBtn.className = 'kol-icon-btn kol-interactive';
    muteBtn.addEventListener('click', this.onMuteToggle);
    this.muteBtn = muteBtn;

    topBar.append(langBtn, muteBtn);

    const header = document.createElement('header');
    header.className = 'kol-title-header';

    const titleEl = document.createElement('h1');
    titleEl.className = 'kol-title-main';
    this.titleEl = titleEl;

    const subtitleEl = document.createElement('p');
    subtitleEl.className = 'kol-title-sub';
    this.subtitleEl = subtitleEl;

    header.append(titleEl, subtitleEl);
    topSection.append(topBar, header);

    // Bottom stack: speech bubble + compact vitals + toast + start button
    const bottomStack = document.createElement('div');
    bottomStack.className = 'kol-bottom-stack';

    const speechEl = document.createElement('div');
    speechEl.className = 'kol-speech-bubble';
    if (this.services.offlineRecovery.isStillExhaustedNextDay) {
      speechEl.classList.add('kol-exhausted');
    }
    this.speechEl = speechEl;

    const vitalsStrip = this.createVitalsStrip();

    const toastEl = document.createElement('div');
    toastEl.className = 'kol-toast';
    toastEl.setAttribute('role', 'status');
    this.toastEl = toastEl;

    const startBtn = document.createElement('button');
    startBtn.type = 'button';
    startBtn.id = 'btn-start-game';
    startBtn.className = 'kol-primary-btn kol-interactive';
    startBtn.addEventListener('click', this.onStartClick);
    this.startBtn = startBtn;

    bottomStack.append(speechEl, vitalsStrip, toastEl, startBtn);
    overlay.append(topSection, bottomStack);
  }

  private createVitalsStrip(): HTMLDivElement {
    const v = this.services.vitals.getState();
    const strip = document.createElement('div');
    strip.className = 'kol-vitals-strip';

    const makeCell = (
      fillClass: string,
      value: number,
      max: number
    ): { cell: HTMLDivElement; labelEl: HTMLSpanElement } => {
      const cell = document.createElement('div');
      cell.className = 'kol-vital-cell';

      const head = document.createElement('div');
      head.className = 'kol-vital-head';

      const labelEl = document.createElement('span');
      const valEl = document.createElement('span');
      valEl.textContent = `${Math.round(value)}/${Math.round(max)}`;

      head.append(labelEl, valEl);

      const track = document.createElement('div');
      track.className = 'kol-vital-track';
      const fill = document.createElement('div');
      fill.className = `kol-vital-fill ${fillClass}`;
      fill.style.width = `${Math.max(0, Math.min(100, (value / max) * 100))}%`;
      track.append(fill);

      cell.append(head, track);
      return { cell, labelEl };
    };

    const hp = makeCell('kol-fill-hp', v.hp, v.maxHp);
    const mana = makeCell('kol-fill-mana', v.mana, v.maxMana);
    const fatigue = makeCell('kol-fill-fatigue', v.fatigue, v.maxFatigue);

    this.hpLabelEl = hp.labelEl;
    this.manaLabelEl = mana.labelEl;
    this.fatigueLabelEl = fatigue.labelEl;

    strip.append(hp.cell, mana.cell, fatigue.cell);
    return strip;
  }

  private refreshLocalizedTexts(): void {
    const { i18n, saveData, offlineRecovery, audio } = this.services;
    const isCursed = saveData.curseTriggered || this.services.story.isPermanentDeath();

    if (this.titleEl) {
      this.titleEl.textContent = i18n.t(GAME_DATA.gameTitle);
    }
    if (this.subtitleEl) {
      this.subtitleEl.textContent = i18n.t(isCursed ? TITLE_CURSED_SUBTITLE : TITLE_SUBTITLE);
    }
    if (this.langBtn) {
      this.langBtn.textContent = i18n.label('langToggle');
      this.langBtn.setAttribute(
        'aria-label',
        i18n.getLanguage() === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'
      );
    }
    if (this.muteBtn) {
      const muted = audio.isAllMuted();
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
      this.muteBtn.setAttribute(
        'aria-label',
        muted
          ? i18n.t({ ar: 'تفعيل الصوت', en: 'Unmute Audio' })
          : i18n.t({ ar: 'كتم الصوت', en: 'Mute Audio' })
      );
    }
    if (this.speechEl) {
      const line: LocalizedText = offlineRecovery.isStillExhaustedNextDay
        ? LIVE_LINES.nextDayStillTired[0]
        : this.services.vitals.isHighFatigue()
          ? LIVE_LINES.highFatigue[0]
          : STORY_DIALOGUES.w1_intro_garden.lines[1];
      this.speechEl.textContent = `«${i18n.t(line)}»`;
    }
    if (this.hpLabelEl) this.hpLabelEl.textContent = i18n.label('hpLabel');
    if (this.manaLabelEl) this.manaLabelEl.textContent = i18n.label('manaLabel');
    if (this.fatigueLabelEl) this.fatigueLabelEl.textContent = i18n.label('fatigueLabel');
    if (this.startBtn) {
      const hasProgress = saveData.unlockedLevelIds.length > 1 || saveData.curseTriggered;
      this.startBtn.textContent = i18n.label(hasProgress ? 'continue' : 'start');
    }
    if (this.toastEl && this.toastEl.classList.contains('is-visible')) {
      this.toastEl.textContent = i18n.t(this.activeToastMessage);
    }
  }

  public showExitBackToast(): void {
    if (!this.toastEl) return;
    this.activeToastMessage = {
      ar: 'اضغط رجوع مرة أخرى للخروج',
      en: 'Press back again to exit'
    };
    this.toastEl.textContent = this.services.i18n.t(this.activeToastMessage);
    this.toastEl.classList.add('is-visible');
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = setTimeout(() => {
      this.toastEl?.classList.remove('is-visible');
    }, 2000);
  }

  private readonly onLanguageToggle = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    const nextLang = this.services.i18n.toggleLanguage();
    this.services.saveData.language = nextLang;
    this.services.saveSystem.save(this.services.saveData);
  };

  private readonly onMuteToggle = (): void => {
    this.services.audio.unlock();
    const nextMuted = !this.services.audio.isAllMuted();
    this.services.audio.setAllMuted(nextMuted);
    this.services.saveData.settings.mutedMusic = nextMuted;
    this.services.saveData.settings.mutedSfx = nextMuted;
    this.services.saveSystem.save(this.services.saveData);
    if (!nextMuted) {
      this.services.audio.playUiClick();
    }
    this.refreshLocalizedTexts();
  };

  private readonly onStartClick = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    this.services.audio.startMusic();
    this.scene.start('WorldMapScene');
  };

  private cleanup(): void {
    if (this.unsubscribeI18n) {
      this.unsubscribeI18n();
      this.unsubscribeI18n = null;
    }
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
      this.toastTimeout = null;
    }
    this.langBtn?.removeEventListener('click', this.onLanguageToggle);
    this.muteBtn?.removeEventListener('click', this.onMuteToggle);
    this.startBtn?.removeEventListener('click', this.onStartClick);

    this.langBtn = null;
    this.muteBtn = null;
    this.titleEl = null;
    this.subtitleEl = null;
    this.speechEl = null;
    this.startBtn = null;
    this.toastEl = null;
    this.hpLabelEl = null;
    this.manaLabelEl = null;
    this.fatigueLabelEl = null;

    if (this.overlayRoot) {
      this.overlayRoot.replaceChildren();
      this.overlayRoot = null;
    }
  }
}
