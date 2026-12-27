import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, getNextCampaignNode, WORLDS } from '../config/balance';
import { WorldStateSystem } from '../core/world/WorldStateSystem';
import { REGISTRY_SERVICES_KEY, type GameRuntimeServices } from '../scenes/BootScene';
import type { AppState, LevelConfig, LocalizedText, WorldConfig } from '../types/gameTypes';

export type MiniGamePhase = 'INTRO' | 'PLAYING' | 'PAUSED' | 'WON' | 'LOST';

export interface MiniGameInitData {
  levelId: string;
  returnTo?: 'match3' | 'story_choice' | 'world_map' | 'w1_choice';
  returnLevelId?: string;
  choiceLevelId?: string;
}

export abstract class BaseMiniGameScene extends Phaser.Scene {
  protected services!: GameRuntimeServices;
  protected initData!: MiniGameInitData;
  protected levelConfig!: LevelConfig;
  protected worldConfig!: WorldConfig;
  protected appState: AppState = 'PLAYING_MINIGAME';
  protected phase: MiniGamePhase = 'INTRO';
  protected disposed = false;

  private wrapperEl: HTMLDivElement | null = null;
  private statusPillEl: HTMLDivElement | null = null;
  private bottomSlotEl: HTMLDivElement | null = null;
  private modalHostEl: HTMLDivElement | null = null;
  private langBtn: HTMLButtonElement | null = null;
  private retryBtn: HTMLButtonElement | null = null;
  private pauseBtn: HTMLButtonElement | null = null;

  private currentStatusText: LocalizedText = { ar: '', en: '' };
  private unsubscribeI18n: (() => void) | null = null;
  private motherEchoJustTriggered = false;
  private permanentDeathJustTriggered = false;

  public init(data?: MiniGameInitData): void {
    this.services = this.game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices;
    const levelId = data?.levelId ?? this.getDefaultLevelId();
    this.initData = {
      levelId,
      returnTo: data?.returnTo ?? 'match3',
      returnLevelId: data?.returnLevelId ?? this.services.saveData.currentLevelId,
      choiceLevelId: data?.choiceLevelId ?? levelId.replace('_mg1', '_choice')
    };

    const resolved = this.findMiniGameLevel(this.initData.levelId);
    this.worldConfig = resolved.world;
    this.levelConfig = resolved.level;
  }

  public create(): void {
    this.disposed = false;
    this.appState = 'PLAYING_MINIGAME';
    this.phase = 'INTRO';
    this.motherEchoJustTriggered = false;
    this.permanentDeathJustTriggered = false;

    this.cameras.main.setBackgroundColor(this.getBackdropHex());
    this.drawMedievalFrame();
    this.mountBaseOverlay();

    this.onMiniGameCreate();

    // Pause physics until player clicks Start on Intro overlay
    this.setPhysicsPaused(true);
    this.showPhaseModal('INTRO');

    this.unsubscribeI18n = this.services.i18n.subscribe(() => {
      this.refreshBaseTexts();
      this.onLanguageChanged();
    });
    this.refreshBaseTexts();

    this.input.keyboard?.on('keydown', this.handleBaseKeyDown, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanupBase, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanupBase, this);
  }

  public pauseFromVisibility(): void {
    if (this.disposed) return;
    this.services.saveSystem.touchSessionTimestamp(this.services.saveData, Date.now());
    this.setPhysicsPaused(true);
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
      this.showPhaseModal('PAUSED');
    }
  }

  protected abstract getDefaultLevelId(): string;
  protected abstract getTitleLocalized(): LocalizedText;
  protected abstract getBackdropHex(): string;
  protected abstract onMiniGameCreate(): void;
  protected abstract onMiniGameStart(): void;
  protected abstract onMiniGameCleanup(): void;

  protected onMiniGamePauseChanged(_paused: boolean): void {
    // Optional override
  }

  protected onLanguageChanged(): void {
    // Optional override
  }

  protected getBottomSlot(): HTMLDivElement | null {
    return this.bottomSlotEl;
  }

  protected setStatusPill(text: LocalizedText): void {
    this.currentStatusText = text;
    if (this.statusPillEl) {
      this.statusPillEl.textContent = this.services.i18n.t(text);
    }
  }

  protected setPhysicsPaused(paused: boolean): void {
    const maybeMatter = (this as unknown as { matter?: Phaser.Physics.Matter.MatterPhysics }).matter;
    if (maybeMatter && maybeMatter.world) {
      if (paused) maybeMatter.world.pause();
      else maybeMatter.world.resume();
    }
    this.onMiniGamePauseChanged(paused);
  }

  protected triggerWin(): void {
    if (this.phase !== 'PLAYING' || this.disposed) return;
    this.phase = 'WON';
    this.setPhysicsPaused(true);
    this.services.audio.playAmplifyChord();

    const { story, saveData, saveSystem } = this.services;
    const reward = this.levelConfig.knowledgeReward ?? 0;
    if (reward > 0) {
      story.awardLevelKnowledgeOnce(this.levelConfig.id, reward, saveData.rewardedLevelIds);
    }
    // Idempotent storyTick advancement (+1 strictly once per unique completed minigame stage)
    WorldStateSystem.advanceStoryTickAndProcess(saveData, this.levelConfig.id);
    const nextNode = getNextCampaignNode(this.levelConfig.id);
    if (nextNode) {
      if (!saveData.unlockedLevelIds.includes(nextNode.level.id)) {
        saveData.unlockedLevelIds.push(nextNode.level.id);
      }
      saveData.currentWorldId = nextNode.world.worldId;
      saveData.currentLevelId = nextNode.level.id;
    }
    saveSystem.save(saveData);
    this.showPhaseModal('WON');
  }

  protected triggerLoss(): void {
    if (this.phase !== 'PLAYING' || this.disposed) return;
    this.phase = 'LOST';
    this.setPhysicsPaused(true);
    this.services.audio.playBloodCrack();

    const { vitals, story, saveData, saveSystem } = this.services;
    vitals.recordCollapseOrLoss();
    const res = story.recordCollapseOrLoss();
    this.motherEchoJustTriggered = res.motherEcho.triggered;
    this.permanentDeathJustTriggered = res.isPermanentDeath;

    if (res.motherEcho.triggered) {
      vitals.restoreAfterMotherEcho(res.motherEcho.restoreHp);
    }

    saveSystem.save(saveData);

    if (res.isPermanentDeath) {
      this.services.audio.setMusicMode('wind_empty', 1.0, 0);
      this.scene.start('EndingScene', { endingId: 'ending_death_silent' });
      return;
    }

    this.showPhaseModal('LOST');
  }

  protected instantRestart(): void {
    if (this.disposed) return;
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    this.scene.restart(this.initData);
  }

  protected returnToStoryFlow(won: boolean): void {
    if (this.disposed) return;
    this.services.audio.playUiClick();
    if (won && (this.initData.returnTo === 'story_choice' || this.initData.returnTo === 'w1_choice')) {
      this.scene.start('Match3Scene', {
        levelId: this.initData.returnLevelId ?? `w${this.worldConfig.worldId}_l5`,
        openChoiceLevelId: this.initData.choiceLevelId ?? `w${this.worldConfig.worldId}_choice`
      });
      return;
    }
    if (this.initData.returnTo === 'world_map') {
      this.scene.start('WorldMapScene');
      return;
    }
    this.scene.start('Match3Scene', {
      levelId: this.initData.returnLevelId ?? `w${this.worldConfig.worldId}_l1`
    });
  }

  private findMiniGameLevel(levelId: string): { world: WorldConfig; level: LevelConfig } {
    for (const w of WORLDS) {
      const found = w.levels.find((l) => l.id === levelId && l.type === 'minigame');
      if (found) return { world: w, level: found };
    }
    const fallbackWorld = WORLDS[0];
    const fallbackLevel = fallbackWorld.levels.find((l) => l.type === 'minigame')!;
    return { world: fallbackWorld, level: fallbackLevel };
  }

  private drawMedievalFrame(): void {
    const g = this.add.graphics().setDepth(0);
    g.lineStyle(2, 0xb45309, 0.45);
    g.strokeRect(8, 8, GAME_WIDTH - 16, GAME_HEIGHT - 16);
    g.lineStyle(1, 0x78716c, 0.28);
    g.strokeRect(12, 12, GAME_WIDTH - 24, GAME_HEIGHT - 24);
  }

  private mountBaseOverlay(): void {
    const root = document.getElementById('ui-overlay');
    if (!root) return;

    root.replaceChildren();
    root.dataset.theme = 'cursed';

    const wrapper = document.createElement('div');
    wrapper.className = 'kol-m3-root';
    this.wrapperEl = wrapper;

    // Compact top HUD bar (sits cleanly above y=64 so all arenas y>=96..140 are 100% clear)
    const topBar = document.createElement('div');
    topBar.id = 'mg-top-bar';
    topBar.className = 'kol-top-bar';
    topBar.style.gap = '5px';
    topBar.style.pointerEvents = 'auto';

    const statusPill = document.createElement('div');
    statusPill.id = 'mg-status-pill';
    statusPill.className = 'kol-stat-pill kol-tabular';
    statusPill.style.minHeight = '44px';
    statusPill.style.minWidth = '0';
    statusPill.style.padding = '0 6px';
    statusPill.style.flex = '1';
    statusPill.style.overflow = 'hidden';
    statusPill.style.textOverflow = 'ellipsis';
    statusPill.style.justifyContent = 'center';
    statusPill.style.fontSize = '11px';
    statusPill.style.border = '1.5px solid rgba(180, 83, 9, 0.55)';
    statusPill.style.background = 'rgba(24, 24, 27, 0.92)';
    statusPill.style.color = '#fef3c7';
    this.statusPillEl = statusPill;

    const langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.id = 'btn-lang-toggle';
    langBtn.className = 'kol-icon-btn kol-interactive';
    langBtn.style.padding = '0 8px';
    langBtn.style.flex = '0 0 auto';
    langBtn.addEventListener('click', this.onToggleLanguage);
    this.langBtn = langBtn;

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.id = 'btn-mg-retry-top';
    retryBtn.className = 'kol-icon-btn kol-interactive';
    retryBtn.style.padding = '0';
    retryBtn.style.flex = '0 0 44px';
    retryBtn.textContent = '↻';
    retryBtn.addEventListener('click', this.onRetryClick);
    this.retryBtn = retryBtn;

    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.id = 'btn-mg-pause';
    pauseBtn.className = 'kol-icon-btn kol-interactive';
    pauseBtn.style.padding = '0';
    pauseBtn.style.flex = '0 0 44px';
    pauseBtn.textContent = '⏸';
    pauseBtn.addEventListener('click', this.onPauseClick);
    this.pauseBtn = pauseBtn;

    topBar.append(statusPill, langBtn, retryBtn, pauseBtn);

    const bottomSlot = document.createElement('div');
    bottomSlot.id = 'mg-bottom-slot';
    bottomSlot.style.display = 'flex';
    bottomSlot.style.flexDirection = 'column';
    bottomSlot.style.gap = '6px';
    bottomSlot.style.pointerEvents = 'none';
    this.bottomSlotEl = bottomSlot;

    const modalHost = document.createElement('div');
    modalHost.id = 'hud-modal-host';
    this.modalHostEl = modalHost;

    wrapper.append(topBar, bottomSlot);
    root.append(wrapper, modalHost);
  }

  private showPhaseModal(mode: Exclude<MiniGamePhase, 'PLAYING'>): void {
    if (!this.modalHostEl) return;
    this.modalHostEl.replaceChildren();

    const { i18n } = this.services;
    const backdrop = document.createElement('div');
    backdrop.id = `mg-modal-${mode.toLowerCase()}`;
    backdrop.className = 'kol-modal-backdrop';

    const card = document.createElement('div');
    card.className = 'kol-modal-card';

    const title = document.createElement('h2');
    title.className = 'kol-modal-title';

    const body = document.createElement('p');
    body.className = 'kol-choice-quote';

    const actions = document.createElement('div');
    actions.className = 'kol-settings-group';

    const addBtn = (id: string, text: string, onClick: () => void, variant?: 'active' | 'danger') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = `kol-action-btn${variant === 'active' ? ' is-active' : variant === 'danger' ? ' is-danger' : ''}`;
      b.style.minHeight = '48px';
      b.textContent = text;
      b.addEventListener('click', onClick);
      actions.append(b);
    };

    if (mode === 'INTRO') {
      title.textContent = i18n.t(this.getTitleLocalized());
      body.textContent = this.levelConfig.storyIntroLine
        ? i18n.t(this.levelConfig.storyIntroLine)
        : '';
      addBtn(
        'btn-mg-start',
        i18n.label('start'),
        () => {
          this.services.audio.unlock();
          this.services.audio.playUiClick();
          this.clearPhaseModal();
          this.phase = 'PLAYING';
          this.onMiniGameStart();
        },
        'active'
      );
      addBtn('btn-mg-back', i18n.t({ ar: 'العودة للّوحة', en: 'Back to Board' }), () => {
        this.returnToStoryFlow(false);
      });
    } else if (mode === 'PAUSED') {
      title.textContent = i18n.t({ ar: 'إيقاف مؤقت', en: 'Paused' });
      body.textContent = i18n.t({
        ar: 'توقفت المحاكاة وحُفظ وقت الجلسة تلقائياً.',
        en: 'Simulation paused and session timestamp saved.'
      });
      addBtn(
        'btn-mg-resume',
        i18n.label('continue'),
        () => {
          this.services.audio.playUiClick();
          this.clearPhaseModal();
          this.phase = 'PLAYING';
          this.setPhysicsPaused(false);
        },
        'active'
      );
      addBtn('btn-mg-retry', i18n.label('retry'), () => this.instantRestart());
      addBtn('btn-mg-back', i18n.t({ ar: 'العودة للّوحة', en: 'Back to Board' }), () => {
        this.returnToStoryFlow(false);
      });
    } else if (mode === 'WON') {
      title.textContent = i18n.t({ ar: 'نجوتِ من الفخ!', en: 'Survived the Trap!' });
      body.textContent = this.levelConfig.storyWinLine
        ? i18n.t(this.levelConfig.storyWinLine)
        : '';
      addBtn(
        'btn-mg-continue',
        i18n.label('continue'),
        () => this.returnToStoryFlow(true),
        'active'
      );
      addBtn('btn-mg-retry', i18n.label('retry'), () => this.instantRestart());
    } else if (mode === 'LOST') {
      title.textContent = this.motherEchoJustTriggered
        ? i18n.t({ ar: 'همس الأم أنقذ روحكِ!', en: "Mother's Echo Saved Your Soul!" })
        : this.permanentDeathJustTriggered
          ? i18n.t({ ar: 'نهاية الفناء الصامت', en: 'The Silent Ruin' })
          : i18n.t({ ar: 'تصدّع جزء من روحكِ', en: 'A Shard of Soul Cracked' });

      body.textContent = this.motherEchoJustTriggered
        ? i18n.t({
            ar: '«ليس اليوم يا صغيرتي... لن يأخذنا الختم معاً.» عادت روحكِ إلى 18 لمرة واحدة فقط.',
            en: '"Not today, my little one... this seal will not take us both." Your soul was restored to 18 once.'
          })
        : i18n.t({
            ar: 'تصدّع جزء من روحكِ... لكن الساحة لا تسمح لكِ بالرحيل بعد.',
            en: 'A fragment of your soul cracked... yet the courtyard will not let you leave.'
          });

      addBtn('btn-mg-retry', i18n.label('retry'), () => this.instantRestart(), 'active');
      addBtn('btn-mg-back', i18n.t({ ar: 'العودة للّوحة', en: 'Back to Board' }), () => {
        this.returnToStoryFlow(false);
      });
    }

    card.append(title, body, actions);
    backdrop.append(card);
    this.modalHostEl.append(backdrop);
  }

  private clearPhaseModal(): void {
    if (this.modalHostEl) {
      this.modalHostEl.replaceChildren();
    }
  }

  public isGameplayPausedOrModal(): boolean {
    return this.phase !== 'PLAYING';
  }

  public pauseForBackButton(): void {
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
      this.setPhysicsPaused(true);
      this.showPhaseModal('PAUSED');
    }
  }

  private refreshBaseTexts(): void {
    const { i18n } = this.services;
    if (this.langBtn) {
      this.langBtn.textContent = i18n.label('langToggle');
      this.langBtn.setAttribute(
        'aria-label',
        i18n.t({ ar: 'تبديل اللغة إلى الإنجليزية', en: 'Switch Language to Arabic' })
      );
    }
    if (this.retryBtn) {
      this.retryBtn.setAttribute('aria-label', i18n.label('retry'));
    }
    if (this.pauseBtn) {
      this.pauseBtn.setAttribute('aria-label', i18n.t({ ar: 'إيقاف مؤقت', en: 'Pause' }));
    }
    if (this.statusPillEl) {
      this.statusPillEl.textContent = i18n.t(this.currentStatusText);
    }
    if (this.phase !== 'PLAYING') {
      this.showPhaseModal(this.phase);
    }
  }

  private readonly onToggleLanguage = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    const next = this.services.i18n.toggleLanguage();
    this.services.saveData.language = next;
    this.services.saveSystem.save(this.services.saveData);
  };

  private readonly onRetryClick = (): void => {
    this.instantRestart();
  };

  private readonly onPauseClick = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    if (this.phase === 'PLAYING') {
      this.phase = 'PAUSED';
      this.setPhysicsPaused(true);
      this.showPhaseModal('PAUSED');
    } else if (this.phase === 'PAUSED') {
      this.clearPhaseModal();
      this.phase = 'PLAYING';
      this.setPhysicsPaused(false);
    }
  };

  private handleBaseKeyDown(event: KeyboardEvent): void {
    if (event.key === 'r' || event.key === 'R') {
      this.instantRestart();
      return;
    }
    if (event.key === 'p' || event.key === 'P' || event.key === 'Escape') {
      this.onPauseClick();
    }
  }

  private cleanupBase(): void {
    this.disposed = true;
    this.setPhysicsPaused(true);
    this.input.keyboard?.off('keydown', this.handleBaseKeyDown, this);
    this.onMiniGameCleanup();

    if (this.unsubscribeI18n) {
      this.unsubscribeI18n();
      this.unsubscribeI18n = null;
    }

    this.langBtn?.removeEventListener('click', this.onToggleLanguage);
    this.retryBtn?.removeEventListener('click', this.onRetryClick);
    this.pauseBtn?.removeEventListener('click', this.onPauseClick);

    this.wrapperEl?.remove();
    this.modalHostEl?.remove();
    this.wrapperEl = null;
    this.modalHostEl = null;
  }
}
