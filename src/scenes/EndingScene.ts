import Phaser from 'phaser';
import {
  ENDING_BY_ID,
  GAME_CENTER_X,
  GAME_HEIGHT,
  GAME_WIDTH
} from '../config/balance';
import { WorldStateSystem } from '../core/world/WorldStateSystem';
import { PORTRAIT_TEXTURE_KEY } from '../renderer/ProceduralAssets';
import type {
  AppState,
  EndingDefinition,
  EndingId,
  EndingSceneInitData,
  EpilogueAxis,
  LocalizedText
} from '../types/gameTypes';
import { REGISTRY_SERVICES_KEY, type GameRuntimeServices } from './BootScene';

const EPILOGUE_AXIS_LABELS: Record<EpilogueAxis, LocalizedText> = {
  policy: { ar: 'أثر المرسوم', en: 'Decree Aftermath' },
  archive: { ar: 'أثر دار السجل', en: 'Archive House' },
  brothers: { ar: 'مصير الإخوة', en: 'The Three Brothers' },
  mother: { ar: 'سرّ الملكة أروى', en: 'Queen Arwa’s Truth' }
};

export class EndingScene extends Phaser.Scene {
  private services!: GameRuntimeServices;
  private appState: AppState = 'ENDING';
  private endingId!: EndingId;
  private endingDef!: EndingDefinition;
  private isPreview = false;
  private disposed = false;

  private magicCircle?: Phaser.GameObjects.Image;
  private rootEl: HTMLDivElement | null = null;
  private unsubscribeI18n: (() => void) | null = null;

  constructor() {
    super({ key: 'EndingScene' });
  }

  public init(data?: EndingSceneInitData): void {
    this.services = this.game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices;
    this.endingId =
      data?.endingId ??
      this.services.story.evaluateEnding(undefined, {
        atEndingGate: true,
        chapterChoicesMade: this.services.saveData.chapterChoicesMade,
        decisionLedger: this.services.saveData.decisionLedger
      });
    this.endingDef = ENDING_BY_ID[this.endingId];
    this.isPreview = Boolean(data?.isPreview);
  }

  public create(): void {
    this.disposed = false;
    this.appState = 'ENDING';

    this.applyEndingAudioAndVisuals();
    this.mountEndingOverlay();

    this.unsubscribeI18n = this.services.i18n.subscribe(() => {
      this.renderEndingUi();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);
  }

  public update(_time: number, delta: number): void {
    if (this.disposed) return;
    const dt = Math.min(delta / 1000, 0.05);
    if (
      this.magicCircle &&
      this.endingId !== 'ending_death_silent' &&
      !this.services.saveData.settings.reducedMotion
    ) {
      this.magicCircle.rotation += 0.05 * dt;
    }
  }

  public pauseFromVisibility(): void {
    if (this.disposed) return;
    this.services.saveSystem.touchSessionTimestamp(this.services.saveData, Date.now());
  }

  private applyEndingAudioAndVisuals(): void {
    const { audio } = this.services;

    // 1. Audio + Background palette strictly per ending definition
    let bgHex = '#141414';
    let circleTint = 0x52525b;
    let circleAlpha = 0.2;

    if (this.endingId === 'ending_death_silent') {
      bgHex = '#141414';
      circleTint = 0x52525b;
      circleAlpha = 0.16;
      audio.setMusicMode('wind_empty', 1.0, 0);
      audio.startMusic();
    } else if (this.endingId === 'ending_rosy_delusion') {
      bgHex = this.endingDef.paletteOverride?.bg ?? '#FF9CE3';
      circleTint = 0xff1493;
      circleAlpha = 0.42;
      audio.setMusicMode('innocent_major', 1.18, 0.14);
      audio.startMusic();
    } else if (this.endingId === 'ending_sovereign_redress') {
      bgHex = '#1A1530';
      circleTint = 0xf59e0b;
      circleAlpha = 0.36;
      audio.setMusicMode('innocent_major', 0.88, 0);
      audio.startMusic();
    } else {
      // ending_free_departure (Default Fallback)
      bgHex = '#1E3A5F';
      circleTint = 0xfde68a;
      circleAlpha = 0.34;
      audio.setMusicMode('innocent_major', 0.92, 0);
      audio.startMusic();
    }

    this.cameras.main.setBackgroundColor(bgHex);

    // Subtle dawn sky band for Free Departure
    const g = this.add.graphics().setDepth(0);
    if (this.endingId === 'ending_free_departure') {
      g.fillStyle(0x38bdf8, 0.25);
      g.fillRect(0, 0, GAME_WIDTH, 240);
      g.fillStyle(0xf59e0b, 0.22);
      g.fillRect(0, 240, GAME_WIDTH, 110);
    }

    g.lineStyle(2, circleTint, 0.55);
    g.strokeRect(10, 10, GAME_WIDTH - 20, GAME_HEIGHT - 20);

    this.magicCircle = this.add
      .image(GAME_CENTER_X, 186, 'magic_circle')
      .setScale(0.74)
      .setAlpha(circleAlpha)
      .setTint(circleTint)
      .setDepth(1);

    // Crisp 64x64 pixel-art ending portrait scaled cleanly 2x (128x128)
    this.add
      .image(GAME_CENTER_X, 186, PORTRAIT_TEXTURE_KEY[this.endingDef.portrait])
      .setScale(2)
      .setDepth(5);
  }

  private mountEndingOverlay(): void {
    const overlayRoot = document.getElementById('ui-overlay');
    if (!overlayRoot) return;
    overlayRoot.replaceChildren();

    const rootEl = document.createElement('div');
    rootEl.id = 'ending-scene-overlay';
    rootEl.className = 'kol-ending-root';
    this.rootEl = rootEl;
    overlayRoot.append(rootEl);

    this.renderEndingUi();
  }

  private renderEndingUi(): void {
    const overlayRoot = document.getElementById('ui-overlay');
    if (!overlayRoot || !this.rootEl) return;

    const { i18n, spellLog, story } = this.services;
    overlayRoot.dataset.theme =
      this.endingId === 'ending_death_silent'
        ? 'silent'
        : this.endingId === 'ending_rosy_delusion'
          ? 'rosy_delusion'
          : 'cursed';

    this.rootEl.replaceChildren();

    // Top bar with EN / عربي toggle
    const topBar = document.createElement('div');
    topBar.className = 'kol-top-bar';
    topBar.style.pointerEvents = 'auto';

    const badge = document.createElement('div');
    badge.className = 'kol-stat-pill';
    badge.style.minHeight = '44px';
    badge.style.padding = '0 10px';
    badge.textContent = this.isPreview
      ? i18n.t({ ar: 'معاينة النهاية (Dev)', en: 'Ending Preview (Dev)' })
      : i18n.t({ ar: 'خاتمة مملكة النور', en: 'Epilogue • Kingdom of Light' });

    const langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.id = 'btn-lang-toggle';
    langBtn.className = 'kol-icon-btn kol-interactive';
    langBtn.textContent = i18n.label('langToggle');
    langBtn.setAttribute(
      'aria-label',
      i18n.t({ ar: 'تبديل اللغة إلى الإنجليزية', en: 'Switch Language to Arabic' })
    );
    langBtn.addEventListener('click', () => {
      this.services.audio.unlock();
      this.services.audio.playUiClick();
      const next = this.services.i18n.toggleLanguage();
      this.services.saveData.language = next;
      this.services.saveSystem.save(this.services.saveData);
    });

    topBar.append(badge, langBtn);

    // Bottom Ending Epilogue Card
    const card = document.createElement('div');
    card.id = `ending-card-${this.endingId}`;
    card.className = 'kol-ending-card';

    const title = document.createElement('h1');
    title.className = 'kol-modal-title';
    title.style.fontSize = '17px';
    title.textContent = i18n.t(this.endingDef.title);

    const linesWrap = document.createElement('div');
    linesWrap.style.display = 'flex';
    linesWrap.style.flexDirection = 'column';
    linesWrap.style.gap = '6px';
    for (const line of this.endingDef.lines) {
      const p = document.createElement('p');
      p.className = 'kol-choice-quote';
      p.textContent = i18n.t(line);
      linesWrap.append(p);
    }

    // 4-Axis Epilogue Variants (layered cleanly over the chosen ending without adding a 5th ending)
    const variants = WorldStateSystem.buildEpilogueVariants(
      WorldStateSystem.buildEvalContext(this.services.saveData)
    );
    const variantsSection = document.createElement('div');
    variantsSection.id = 'ending-epilogue-variants';
    variantsSection.className = 'kol-epilogue-list';

    if (variants.length > 0) {
      const varHeading = document.createElement('div');
      varHeading.className = 'kol-epilogue-heading';
      varHeading.textContent = i18n.t({
        ar: 'صدى قراراتك في المملكة',
        en: 'Echoes of Your Choices Across the Realm'
      });
      variantsSection.append(varHeading);

      for (const variant of variants) {
        const item = document.createElement('div');
        item.className = 'kol-epilogue-card';
        item.dataset.epilogueAxis = variant.axis;
        item.dataset.epilogueId = variant.id;

        const axisLabel = document.createElement('div');
        axisLabel.className = 'kol-epilogue-axis';
        axisLabel.textContent = i18n.t(EPILOGUE_AXIS_LABELS[variant.axis]);

        const textEl = document.createElement('p');
        textEl.className = 'kol-epilogue-text';
        textEl.textContent = i18n.t(variant.text);

        item.append(axisLabel, textEl);
        variantsSection.append(item);
      }
    }

    const summary = document.createElement('div');
    summary.className = 'kol-choice-bridge kol-tabular';
    const ns = story.getState();
    summary.textContent =
      this.endingId === 'ending_sovereign_redress'
        ? `${i18n.label('spellLogBtn')}: ${spellLog.getDiscoveredCount()}/${spellLog.getTotalRulesCount()} • ${i18n.t({ ar: `المعرفة ${ns.knowledge} • العدل ${ns.mercyChoices}`, en: `Knowledge ${ns.knowledge} • Justice ${ns.mercyChoices}` })}`
        : `${i18n.label('spellLogBtn')}: ${spellLog.getDiscoveredCount()}/${spellLog.getTotalRulesCount()}`;

    const actions = document.createElement('div');
    actions.className = 'kol-settings-group';

    const addBtn = (id: string, text: string, onClick: () => void, variant?: 'active' | 'danger') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.className = `kol-action-btn${variant === 'active' ? ' is-active' : variant === 'danger' ? ' is-danger' : ''}`;
      btn.style.minHeight = '48px';
      btn.textContent = text;
      btn.addEventListener('click', onClick);
      actions.append(btn);
    };

    if (this.endingId === 'ending_death_silent') {
      addBtn(
        'btn-ending-continue-board',
        i18n.t({ ar: 'الاستمرار على اللوحة الصامتة', en: 'Continue on the Silent Board' }),
        () => {
          this.services.audio.playUiClick();
          this.scene.start('Match3Scene', { levelId: 'w4_l5', eternalMode: 'silent_empty' });
        },
        'active'
      );
    } else if (this.endingId === 'ending_rosy_delusion') {
      addBtn(
        'btn-ending-continue-board',
        i18n.t({ ar: 'متابعة الحلم الوردي', en: 'Stay in the Rosy Dream' }),
        () => {
          this.services.audio.playUiClick();
          this.scene.start('Match3Scene', { levelId: 'w1_l1', eternalMode: 'rosy_dream' });
        },
        'active'
      );
    } else {
      addBtn(
        'btn-ending-world-map',
        i18n.t({ ar: 'خريطة العوالم', en: 'World Map' }),
        () => {
          this.services.audio.playUiClick();
          this.scene.start('WorldMapScene');
        },
        'active'
      );
      addBtn('btn-ending-title', i18n.t({ ar: 'شاشة العنوان', en: 'Title Screen' }), () => {
        this.services.audio.playUiClick();
        this.scene.start('TitleScene');
      });
    }

    if (this.isPreview && (this.endingId === 'ending_death_silent' || this.endingId === 'ending_rosy_delusion')) {
      addBtn('btn-ending-world-map', i18n.t({ ar: 'العودة لخريطة العوالم', en: 'Back to World Map' }), () => {
        this.services.audio.playUiClick();
        this.scene.start('WorldMapScene');
      });
    }

    addBtn(
      'btn-ending-new-journey',
      i18n.t({ ar: 'رحلة جديدة', en: 'New Journey' }),
      () => {
        const fresh = this.services.saveSystem.reset(Date.now());
        this.services.saveData = fresh;
        this.services.i18n.setLanguage(fresh.language);
        this.services.audio.stopAll();
        this.scene.start('BootScene');
      },
      'danger'
    );

    if (variants.length > 0) {
      card.append(title, linesWrap, variantsSection, summary, actions);
    } else {
      card.append(title, linesWrap, summary, actions);
    }
    this.rootEl.append(topBar, card);
  }

  private cleanup(): void {
    this.disposed = true;
    if (this.unsubscribeI18n) {
      this.unsubscribeI18n();
      this.unsubscribeI18n = null;
    }
    this.rootEl?.remove();
    this.rootEl = null;
    void this.appState;
  }
}
