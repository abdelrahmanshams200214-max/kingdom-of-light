import Phaser from 'phaser';
import {
  ELEMENTS,
  GAME_CENTER_X,
  GAME_HEIGHT,
  GAME_WIDTH,
  getMiniGameSceneKey,
  getWorldConfig,
  WORLDS
} from '../config/balance';
import { CompanionSystem } from '../core/world/CompanionSystem';
import { DecisionLedger } from '../core/world/DecisionLedger';
import { WorldStateSystem } from '../core/world/WorldStateSystem';
import {
  ELEMENT_TEXTURE_KEY,
  PORTRAIT_CRACK_TEXTURE_KEY,
  PORTRAIT_TEXTURE_KEY
} from '../renderer/ProceduralAssets';
import type { AppState, ElementType, EndingId, LevelConfig, WorldConfig } from '../types/gameTypes';
import { CompanionPickerModal } from '../ui/CompanionPickerModal';
import { SpellLogModal } from '../ui/SpellLogModal';
import { REGISTRY_SERVICES_KEY, type GameRuntimeServices } from './BootScene';

const WORLD_ROMAN = ['I', 'II', 'III', 'IV'];

export class WorldMapScene extends Phaser.Scene {
  private services!: GameRuntimeServices;
  private appState: AppState = 'WORLD_MAP';
  private expandedWorldId = 1;
  private disposed = false;

  private magicCircle?: Phaser.GameObjects.Image;
  private rootEl: HTMLDivElement | null = null;
  private modalHostEl: HTMLDivElement | null = null;
  private spellLogModal!: SpellLogModal;
  private companionPickerModal!: CompanionPickerModal;
  private unsubscribeI18n: (() => void) | null = null;

  constructor() {
    super({ key: 'WorldMapScene' });
  }

  public create(): void {
    this.disposed = false;
    this.services = this.game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices;
    this.appState = 'WORLD_MAP';
    this.expandedWorldId = this.services.saveData.currentWorldId;

    this.applyWorldMapAtmosphere();
    this.buildCanvasBackdrop();
    this.mountOverlay();

    this.unsubscribeI18n = this.services.i18n.subscribe(() => {
      this.renderWorldMapUi();
      this.spellLogModal.refresh();
      this.companionPickerModal.refresh();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);
  }

  public update(_time: number, delta: number): void {
    if (this.disposed) return;
    const dt = Math.min(delta / 1000, 0.05);
    if (this.magicCircle && !this.services.saveData.settings.reducedMotion) {
      this.magicCircle.rotation += 0.06 * dt;
    }
  }

  public pauseFromVisibility(): void {
    if (this.disposed) return;
    this.services.saveSystem.touchSessionTimestamp(this.services.saveData, Date.now());
  }

  private applyWorldMapAtmosphere(): void {
    const { saveData, story, audio } = this.services;
    const isSilent = story.isPermanentDeath();
    const isCursed = saveData.curseTriggered || isSilent;
    const curWorld = getWorldConfig(saveData.currentWorldId);

    const bgHex = isSilent ? '#141414' : isCursed ? curWorld.palette.bg : '#FCE7F3';
    this.cameras.main.setBackgroundColor(bgHex);

    if (isSilent) {
      audio.setMusicMode('wind_empty', 1.0, 0);
    } else if (isCursed) {
      audio.setMusicMode('cursed_minor', curWorld.audio.tempoMultiplier, curWorld.audio.droneVolume);
    } else {
      audio.setMusicMode('innocent_major', 1.0, 0);
    }
  }

  private buildCanvasBackdrop(): void {
    const isSilent = this.services.story.isPermanentDeath();
    const isCursed = this.services.saveData.curseTriggered || isSilent;

    const g = this.add.graphics().setDepth(0);
    g.lineStyle(2, isCursed ? 0xb45309 : 0xf472b6, 0.45);
    g.strokeRect(8, 8, GAME_WIDTH - 16, GAME_HEIGHT - 16);

    // Subtle vertical runic spine connecting the 4 worlds
    g.lineStyle(2, isCursed ? 0x78350f : 0xf9a8d4, 0.45);
    g.beginPath();
    g.moveTo(GAME_CENTER_X, 110);
    g.lineTo(GAME_CENTER_X, GAME_HEIGHT - 40);
    g.strokePath();

    this.magicCircle = this.add
      .image(GAME_CENTER_X, 340, 'magic_circle')
      .setScale(0.95)
      .setAlpha(isSilent ? 0.14 : isCursed ? 0.24 : 0.22)
      .setTint(isSilent ? 0x52525b : isCursed ? 0xbe123c : 0xec4899)
      .setDepth(1);
  }

  private extractTextureDataUrl(key: string): string {
    try {
      const tex = this.textures.get(key);
      const src = tex.getSourceImage() as HTMLCanvasElement | HTMLImageElement | undefined;
      if (src && typeof (src as HTMLCanvasElement).toDataURL === 'function') {
        return (src as HTMLCanvasElement).toDataURL();
      }
      return this.textures.getBase64(key);
    } catch {
      return '';
    }
  }

  private mountOverlay(): void {
    const overlayRoot = document.getElementById('ui-overlay');
    if (!overlayRoot) return;
    overlayRoot.replaceChildren();

    const runeIcons = {} as Record<ElementType, string>;
    for (const el of ELEMENTS) {
      runeIcons[el.id] = this.extractTextureDataUrl(ELEMENT_TEXTURE_KEY[el.id]);
    }

    const rootEl = document.createElement('div');
    rootEl.className = 'kol-wmap-root';
    this.rootEl = rootEl;

    const modalHost = document.createElement('div');
    modalHost.id = 'hud-modal-host';
    this.modalHostEl = modalHost;

    overlayRoot.append(rootEl, modalHost);

    this.spellLogModal = new SpellLogModal(
      modalHost,
      this.services.i18n,
      this.services.spellLog,
      runeIcons
    );
    this.companionPickerModal = new CompanionPickerModal(modalHost, this.services.i18n);

    this.renderWorldMapUi();
  }

  private renderWorldMapUi(): void {
    const overlayRoot = document.getElementById('ui-overlay');
    if (!overlayRoot || !this.rootEl) return;

    const { saveData, vitals, story, i18n, spellLog } = this.services;
    const isSilent = story.isPermanentDeath();
    const isCursed = saveData.curseTriggered || isSilent;
    overlayRoot.dataset.theme = isSilent ? 'silent' : isCursed ? 'cursed' : 'innocent';

    this.rootEl.replaceChildren();

    // 1. Header with Princess portrait + compact vitals + 4 action buttons
    const header = document.createElement('div');
    header.className = 'kol-wmap-header';

    const topBar = document.createElement('div');
    topBar.className = 'kol-top-bar';
    topBar.style.gap = '5px';

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.id = 'btn-wmap-title';
    titleBtn.className = 'kol-icon-btn kol-interactive';
    titleBtn.style.padding = '0';
    titleBtn.style.flex = '0 0 44px';
    titleBtn.textContent = '⌂';
    titleBtn.setAttribute('aria-label', i18n.t({ ar: 'شاشة العنوان', en: 'Title Screen' }));
    titleBtn.addEventListener('click', () => {
      this.services.audio.playUiClick();
      this.scene.start('TitleScene');
    });

    const heading = document.createElement('div');
    heading.className = 'kol-stat-pill';
    heading.style.flex = '1';
    heading.style.minWidth = '0';
    heading.style.minHeight = '44px';
    heading.style.justifyContent = 'center';
    heading.style.fontSize = '11.5px';
    heading.style.overflow = 'hidden';
    heading.style.textOverflow = 'ellipsis';
    heading.textContent = i18n.t({ ar: 'خريطة العوالم الأربعة', en: 'World Map (4 Chapters)' });

    const logBtn = document.createElement('button');
    logBtn.type = 'button';
    logBtn.id = 'btn-spell-log';
    logBtn.className = 'kol-icon-btn kol-interactive kol-tabular';
    logBtn.style.padding = '0 7px';
    logBtn.style.fontSize = '11.5px';
    logBtn.style.whiteSpace = 'nowrap';
    logBtn.textContent = `📖 ${spellLog.getDiscoveredCount()}/${spellLog.getTotalRulesCount()}`;
    logBtn.setAttribute('aria-label', i18n.label('spellLogBtn'));
    logBtn.addEventListener('click', () => {
      this.services.audio.unlock();
      this.services.audio.playUiClick();
      this.spellLogModal.openSpellLog(() => {}, this.services.saveData);
    });

    const langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.id = 'btn-lang-toggle';
    langBtn.className = 'kol-icon-btn kol-interactive';
    langBtn.style.padding = '0 7px';
    langBtn.style.fontSize = '11.5px';
    langBtn.textContent = i18n.label('langToggle');
    langBtn.setAttribute(
      'aria-label',
      i18n.t({ ar: 'تبديل اللغة إلى الإنجليزية', en: 'Switch Language to Arabic' })
    );
    langBtn.addEventListener('click', this.onToggleLanguage);

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.id = 'btn-settings';
    settingsBtn.className = 'kol-icon-btn kol-interactive';
    settingsBtn.style.padding = '0';
    settingsBtn.style.flex = '0 0 44px';
    settingsBtn.textContent = '⚙';
    settingsBtn.setAttribute('aria-label', i18n.t({ ar: 'الإعدادات', en: 'Settings' }));
    settingsBtn.addEventListener('click', this.onOpenSettings);

    topBar.append(titleBtn, heading, logBtn, langBtn, settingsBtn);

    // Compact Princess Status Card
    const statusCard = document.createElement('div');
    statusCard.className = 'kol-hud-card';

    const portraitBox = document.createElement('div');
    portraitBox.className = 'kol-portrait-box';
    const portraitKey = story.getPortraitKey({
      curseTriggered: saveData.curseTriggered,
      endingId: isSilent ? 'ending_death_silent' : null,
      fatigue: vitals.getState().fatigue,
      hp: vitals.getState().hp
    });
    const pImg = document.createElement('img');
    pImg.className = 'kol-portrait-img';
    pImg.src = this.extractTextureDataUrl(PORTRAIT_TEXTURE_KEY[portraitKey]);
    pImg.alt = portraitKey;
    portraitBox.append(pImg);

    const crackLvl = story.getPortraitCrackLevel();
    if (crackLvl !== 0) {
      const cImg = document.createElement('img');
      cImg.className = 'kol-portrait-crack';
      cImg.src = this.extractTextureDataUrl(PORTRAIT_CRACK_TEXTURE_KEY[crackLvl]);
      cImg.alt = '';
      portraitBox.append(cImg);
    }

    const v = vitals.getState();
    const vCol = document.createElement('div');
    vCol.className = 'kol-hud-main';
    const vGrid = document.createElement('div');
    vGrid.className = 'kol-hud-vitals kol-tabular';

    const appendVitalCell = (labelText: string, valNum: number, maxNum: number, fillClass: string) => {
      const cell = document.createElement('div');
      cell.className = 'kol-vital-cell';

      const head = document.createElement('div');
      head.className = 'kol-vital-head';
      const lSpan = document.createElement('span');
      lSpan.textContent = labelText;
      const vSpan = document.createElement('span');
      vSpan.textContent = String(Math.round(valNum));
      head.append(lSpan, vSpan);

      const track = document.createElement('div');
      track.className = 'kol-vital-track';
      const fill = document.createElement('div');
      fill.className = `kol-vital-fill ${fillClass}`;
      fill.style.width = `${Math.max(0, Math.min(100, Math.round((valNum / maxNum) * 100)))}%`;
      track.append(fill);

      cell.append(head, track);
      vGrid.append(cell);
    };

    appendVitalCell(i18n.label('hpLabel'), v.hp, v.maxHp, 'kol-fill-hp');
    appendVitalCell(i18n.label('manaLabel'), v.mana, v.maxMana, 'kol-fill-mana');
    appendVitalCell(i18n.label('fatigueLabel'), v.fatigue, v.maxFatigue, 'kol-fill-fatigue');

    const quickRow = document.createElement('div');
    quickRow.className = 'kol-goal-row';
    const curLvlText = document.createElement('span');
    curLvlText.className = 'kol-tabular';
    curLvlText.textContent = `${i18n.t({ ar: 'المحطة الحالية:', en: 'Current:' })} ${saveData.currentLevelId.toUpperCase()}`;

    const playNowBtn = document.createElement('button');
    playNowBtn.type = 'button';
    playNowBtn.id = 'btn-wmap-play-current';
    playNowBtn.className = 'kol-action-btn is-active';
    playNowBtn.style.minHeight = '44px';
    playNowBtn.style.minWidth = '64px';
    playNowBtn.style.padding = '4px 10px';
    playNowBtn.style.fontSize = '12px';
    playNowBtn.textContent = i18n.label('continue');
    playNowBtn.addEventListener('click', () => {
      this.services.audio.unlock();
      this.services.audio.playUiClick();
      this.services.audio.startMusic();
      this.launchLevelById(saveData.currentLevelId);
    });

    quickRow.append(curLvlText, playNowBtn);
    vCol.append(quickRow, vGrid);
    statusCard.append(portraitBox, vCol);
    header.append(topBar, statusCard);

    // 2. Vertical 4-World Progression Path
    const list = document.createElement('div');
    list.id = 'wmap-world-list';
    list.className = 'kol-wmap-list';

    WORLDS.forEach((world, idx) => {
      const card = this.buildWorldCard(world, idx);
      list.append(card);
    });

    this.rootEl.append(header, list);
  }

  private buildWorldCard(world: WorldConfig, worldIdx: number): HTMLDivElement {
    const { saveData, i18n } = this.services;
    const unlockedSet = new Set(saveData.unlockedLevelIds);

    const firstId = world.levels[0].id;
    const worldUnlocked = world.worldId === 1 || unlockedSet.has(firstId) || world.levels.some((l) => unlockedSet.has(l.id));
    const choiceId = `w${world.worldId}_choice`;
    const ledger = new DecisionLedger(saveData.decisionLedger);
    const worldCompleted =
      Boolean(saveData.chapterChoicesMade[choiceId]) || ledger.hasDecision(choiceId);

    const tickedSet = new Set(saveData.worldState.storyTickAdvancedLevelIds);
    let unlockedCount = 0;
    let tickedCount = 0;
    for (const l of world.levels) {
      if (unlockedSet.has(l.id)) unlockedCount += 1;
      if (tickedSet.has(l.id)) tickedCount += 1;
    }
    const completedCount = worldCompleted
      ? 7
      : Math.min(6, Math.max(tickedCount, Math.max(0, unlockedCount - 1)));

    const card = document.createElement('div');
    card.id = `wmap-world-${world.worldId}`;
    card.className = `kol-world-card${!worldUnlocked ? ' is-locked' : ''}${saveData.currentWorldId === world.worldId ? ' is-current' : ''}`;

    const headBtn = document.createElement('button');
    headBtn.type = 'button';
    headBtn.className = 'kol-world-head-btn';
    headBtn.disabled = !worldUnlocked;

    const titleWrap = document.createElement('div');
    titleWrap.style.display = 'flex';
    titleWrap.style.alignItems = 'center';
    titleWrap.style.gap = '8px';

    const badge = document.createElement('span');
    badge.className = 'kol-choice-key';
    badge.textContent = WORLD_ROMAN[worldIdx] ?? String(world.worldId);

    const nameSpan = document.createElement('span');
    nameSpan.style.fontSize = '14px';
    nameSpan.style.fontWeight = '800';
    nameSpan.textContent = i18n.t(world.name);

    titleWrap.append(badge, nameSpan);

    const rightSpan = document.createElement('span');
    rightSpan.className = 'kol-tabular';
    rightSpan.style.fontSize = '12px';
    rightSpan.style.fontWeight = '700';
    const icon = !worldUnlocked ? '🔒' : worldCompleted ? '✓' : '✦';
    rightSpan.textContent = `${icon} ${completedCount}/7`;

    headBtn.append(titleWrap, rightSpan);
    headBtn.addEventListener('click', () => {
      if (!worldUnlocked) return;
      this.services.audio.playUiClick();
      this.expandedWorldId = this.expandedWorldId === world.worldId ? -1 : world.worldId;
      this.renderWorldMapUi();
    });
    card.append(headBtn);

    // Expand 7 station buttons when selected
    if (worldUnlocked && this.expandedWorldId === world.worldId) {
      const stationsGrid = document.createElement('div');
      stationsGrid.className = 'kol-world-stations';

      world.levels.forEach((lvl, lIdx) => {
        const isUnlocked = unlockedSet.has(lvl.id) || (world.worldId === 1 && lIdx === 0);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `btn-station-${lvl.id}`;
        btn.className = `kol-station-btn${saveData.currentLevelId === lvl.id ? ' is-current' : ''}`;
        btn.disabled = !isUnlocked;
        btn.textContent = this.formatStationChip(lvl, lIdx);
        btn.addEventListener('click', () => {
          this.services.audio.unlock();
          this.services.audio.playUiClick();
          this.services.audio.startMusic();
          this.launchStation(world, lvl);
        });
        stationsGrid.append(btn);
      });

      card.append(stationsGrid);

      // Chapters 2–4 Companion Picker button (strictly ABSENT in Chapter 1!)
      if (CompanionSystem.isCompanionPickerAvailableForWorld(world.worldId)) {
        const activeNames = CompanionSystem.getActiveCompanionsForWorld(
          saveData.worldState,
          world.worldId
        )
          .map((id) => CompanionSystem.getCompanionById(id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
          .map((c) => i18n.t(c.name));

        const compBtn = document.createElement('button');
        compBtn.type = 'button';
        compBtn.id = `btn-w${world.worldId}-companions`;
        compBtn.className = 'kol-action-btn';
        compBtn.style.minHeight = '44px';
        compBtn.style.width = '100%';
        compBtn.textContent =
          activeNames.length > 0
            ? i18n.t({
                ar: `مرافقو الفصل ${world.worldId}: ${activeNames.join(' + ')} (تعديل)`,
                en: `Ch ${world.worldId} Companions: ${activeNames.join(' + ')} (Change)`
              })
            : i18n.t({
                ar: `اختيار مرافقي الفصل ${world.worldId} (حدّ أقصى 2)`,
                en: `Choose Chapter ${world.worldId} Companions (Max 2)`
              });
        compBtn.addEventListener('click', () => {
          this.services.audio.unlock();
          this.services.audio.playUiClick();
          this.openCompanionPicker(world.worldId, false);
        });
        card.append(compBtn);
      }
    }

    return card;
  }

  private openCompanionPicker(
    worldId: number,
    preLaunchPrompt: boolean,
    onAfterConfirm?: () => void
  ): void {
    if (!CompanionSystem.isCompanionPickerAvailableForWorld(worldId)) {
      return;
    }
    this.companionPickerModal.open(
      this.services.saveData,
      {
        onConfirm: (selected) => {
          this.services.audio.playUiClick();
          CompanionSystem.setActiveCompanions(
            this.services.saveData.worldState,
            selected,
            false,
            worldId
          );
          if (worldId === 3) {
            WorldStateSystem.setFact(this.services.saveData.worldState, 'w3_companion_picker_seen');
          }
          this.services.saveSystem.save(this.services.saveData);
          this.renderWorldMapUi();
          if (onAfterConfirm) {
            onAfterConfirm();
          }
        },
        onCancel: () => {
          this.services.audio.playUiClick();
        }
      },
      { worldId, preLaunchPrompt }
    );
  }

  private formatStationChip(lvl: LevelConfig, idx: number): string {
    const { i18n } = this.services;
    if (lvl.type === 'match3') {
      return `L${idx + 1}`;
    }
    if (lvl.type === 'minigame') {
      return i18n.t({ ar: '⚡ نجاة', en: '⚡ Trial' });
    }
    return i18n.t({ ar: '✦ قرار', en: '✦ Choice' });
  }

  private launchStation(world: WorldConfig, lvl: LevelConfig, skipCompanionPrompt = false): void {
    // Auto-open Companion Picker before first Chapter 3 entry (in normal production mode without ?dev=1!)
    // so players never accidentally trigger soloFallback without choosing Salma & Siraj.
    if (
      world.worldId === 3 &&
      !skipCompanionPrompt &&
      !this.services.saveData.worldState.facts.includes('w3_companion_picker_seen')
    ) {
      this.openCompanionPicker(3, true, () => {
        this.launchStation(world, lvl, true);
      });
      return;
    }

    this.services.saveData.currentWorldId = world.worldId;
    this.services.saveData.currentLevelId = lvl.id;
    this.services.saveSystem.save(this.services.saveData);

    if (lvl.type === 'match3') {
      this.scene.start('Match3Scene', { levelId: lvl.id });
    } else if (lvl.type === 'minigame') {
      const sceneKey = getMiniGameSceneKey(lvl.id);
      this.scene.start(sceneKey, {
        levelId: lvl.id,
        returnTo: 'story_choice',
        returnLevelId: `w${world.worldId}_l5`,
        choiceLevelId: `w${world.worldId}_choice`
      });
    } else if (lvl.type === 'story_choice') {
      this.scene.start('Match3Scene', {
        levelId: `w${world.worldId}_l5`,
        openChoiceLevelId: lvl.id
      });
    }
  }

  private launchLevelById(levelId: string): void {
    for (const w of WORLDS) {
      const found = w.levels.find((l) => l.id === levelId);
      if (found) {
        this.launchStation(w, found);
        return;
      }
    }
    this.scene.start('Match3Scene', { levelId: 'w1_l1' });
  }

  private readonly onToggleLanguage = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    const next = this.services.i18n.toggleLanguage();
    this.services.saveData.language = next;
    this.services.saveSystem.save(this.services.saveData);
  };

  private readonly onOpenSettings = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    this.spellLogModal.openSettings(this.services.saveData, {
      onClose: () => {},
      onToggleLanguage: this.onToggleLanguage,
      onToggleMuteSfx: () => {
        const next = !this.services.saveData.settings.mutedSfx;
        this.services.saveData.settings.mutedSfx = next;
        this.services.audio.setMuteSfx(next);
        this.services.saveSystem.save(this.services.saveData);
      },
      onToggleMuteMusic: () => {
        const next = !this.services.saveData.settings.mutedMusic;
        this.services.saveData.settings.mutedMusic = next;
        this.services.audio.setMuteMusic(next);
        this.services.saveSystem.save(this.services.saveData);
      },
      onToggleReducedMotion: () => {
        this.services.saveData.settings.reducedMotion = !this.services.saveData.settings.reducedMotion;
        this.services.saveSystem.save(this.services.saveData);
      },
      onJumpLevel: (levelId: string) => {
        if (!this.services.saveData.unlockedLevelIds.includes(levelId)) {
          this.services.saveData.unlockedLevelIds.push(levelId);
        }
        this.launchLevelById(levelId);
      },
      onSimulate24h: () => {
        const v = this.services.vitals.getState();
        if (v.fatigue < 85) {
          v.fatigue = 90;
          v.hp = Math.min(v.hp, 45);
        }
        const now = Date.now();
        v.lastSessionAt = now - 24 * 3_600_000;
        this.services.vitals.applyOfflineRecovery(now, { bypassClockGuard: true });
        this.services.saveSystem.save(this.services.saveData);
        this.renderWorldMapUi();
      },
      onToggleBloodDebug: () => {
        this.services.saveData.bloodDebugEnabled = !this.services.saveData.bloodDebugEnabled;
        this.services.saveSystem.save(this.services.saveData);
      },
      onOpenWorldMap: () => {
        this.renderWorldMapUi();
      },
      onOpenChoice: (choiceLevelId: string) => {
        const worldNum = Number(choiceLevelId.charAt(1)) || 1;
        this.scene.start('Match3Scene', {
          levelId: `w${worldNum}_l5`,
          openChoiceLevelId: choiceLevelId
        });
      },
      onLaunchMiniGame: (mgId) => {
        const worldNum = Number(mgId.charAt(1)) || 1;
        this.scene.start(getMiniGameSceneKey(mgId), {
          levelId: mgId,
          returnTo: 'world_map',
          returnLevelId: `w${worldNum}_l5`,
          choiceLevelId: `w${worldNum}_choice`
        });
      },
      onPreviewEnding: (endingId: EndingId) => {
        this.scene.start('EndingScene', { endingId, isPreview: true });
      },
      onResetSave: () => {
        const fresh = this.services.saveSystem.reset(Date.now());
        this.services.saveData = fresh;
        this.services.i18n.setLanguage(fresh.language);
        this.services.audio.stopAll();
        this.scene.start('BootScene');
      }
    });
  };

  public hasOpenModal(): boolean {
    return Boolean(this.companionPickerModal?.isOpen() || this.spellLogModal?.isOpen());
  }

  public closeOpenModal(): boolean {
    if (this.companionPickerModal?.isOpen()) {
      this.companionPickerModal.close();
      return true;
    }
    if (this.spellLogModal?.isOpen()) {
      this.spellLogModal.close();
      return true;
    }
    return false;
  }

  private cleanup(): void {
    this.disposed = true;
    if (this.unsubscribeI18n) {
      this.unsubscribeI18n();
      this.unsubscribeI18n = null;
    }
    this.companionPickerModal?.close();
    this.spellLogModal?.close();
    this.rootEl?.remove();
    this.modalHostEl?.remove();
    this.rootEl = null;
    this.modalHostEl = null;
    void this.appState;
  }
}
