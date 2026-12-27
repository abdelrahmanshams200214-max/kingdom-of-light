import { ELEMENT_BY_ID } from '../config/balance';
import type { I18nSystem } from '../core/I18nSystem';
import { CompanionSystem } from '../core/world/CompanionSystem';
import { normalizeElementId } from '../magic/ElementSystem';
import type {
  AltarSlotState,
  ElementType,
  EternalMode,
  LevelGoal,
  LocalizedText,
  Match3OverlayMode,
  ObstacleType,
  PortraitCrackLevel,
  PortraitKey,
  PrincessVitalsState
} from '../types/gameTypes';

const OBSTACLE_LABELS: Record<Exclude<ObstacleType, 'none'>, LocalizedText> = {
  ice_1: { ar: '❄ جليد', en: '❄ Ice' },
  ice_2: { ar: '❄ جليد سميك', en: '❄ Thick Ice' },
  lock: { ar: '🔒 أقفال', en: '🔒 Locks' },
  sand: { ar: '⏳ رمل', en: '⏳ Sand' }
};

export interface GoalProgressItem {
  goal: LevelGoal;
  current: number;
  target: number;
}

export interface HudSnapshot {
  worldId: number;
  levelId: string;
  eternalMode: EternalMode;
  movesLeft: number;
  score: number;
  goals: GoalProgressItem[];
  vitals: PrincessVitalsState;
  lowMana: boolean;
  portraitKey: PortraitKey;
  portraitCrackLevel: PortraitCrackLevel;
  unlockedLevelIds: string[];
  altarSlots: [AltarSlotState | null, AltarSlotState | null];
  discoveredSpellsCount: number;
  totalSpellsCount: number;
  curseTriggered: boolean;
  isSilentRuin: boolean;
  muted: boolean;
  activeCompanions?: string[];
  repairingCurrentActive?: boolean;
}

export interface HudCallbacks {
  onUseElixir: () => void;
  onOpenSpellLog: () => void;
  onToggleLanguage: () => void;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onOpenWorldMap: () => void;
  onResume: () => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onReturnTitle: () => void;
  onContinueSilent: () => void;
  onResetSave: () => void;
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly i18n: I18nSystem;
  private readonly callbacks: HudCallbacks;
  private readonly runeIcons: Record<ElementType, string>;
  private readonly portraitIcons: Record<PortraitKey, string>;
  private readonly crackIcons: Record<1 | 2 | 3, string>;

  private containerEl: HTMLDivElement | null = null;
  private portraitBoxEl: HTMLDivElement | null = null;
  private portraitImg: HTMLImageElement | null = null;
  private portraitCrackImg: HTMLImageElement | null = null;
  private chapterPips: HTMLSpanElement[] = [];
  private movesLabelEl: HTMLSpanElement | null = null;
  private movesValEl: HTMLSpanElement | null = null;
  private scoreLabelEl: HTMLSpanElement | null = null;
  private scoreValEl: HTMLSpanElement | null = null;
  private goalTextEl: HTMLSpanElement | null = null;
  private lowManaBadgeEl: HTMLSpanElement | null = null;

  private hpLabelEl: HTMLSpanElement | null = null;
  private hpValEl: HTMLSpanElement | null = null;
  private hpFillEl: HTMLDivElement | null = null;
  private manaLabelEl: HTMLSpanElement | null = null;
  private manaValEl: HTMLSpanElement | null = null;
  private manaFillEl: HTMLDivElement | null = null;
  private fatigueLabelEl: HTMLSpanElement | null = null;
  private fatigueValEl: HTMLSpanElement | null = null;
  private fatigueFillEl: HTMLDivElement | null = null;

  private altarSlotEls: [HTMLDivElement | null, HTMLDivElement | null] = [null, null];
  private altarCompanionWrapEl: HTMLDivElement | null = null;
  private barkEl: HTMLDivElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private modalHostEl: HTMLDivElement | null = null;

  private elixirBtn: HTMLButtonElement | null = null;
  private spellLogBtn: HTMLButtonElement | null = null;
  private langBtn: HTMLButtonElement | null = null;
  private muteBtn: HTMLButtonElement | null = null;
  private settingsBtn: HTMLButtonElement | null = null;

  private barkTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private glitchTimer: ReturnType<typeof setTimeout> | null = null;

  private lastSnapshot: HudSnapshot | null = null;
  private activeBarkText: LocalizedText | null = null;
  private activeToastText: LocalizedText | null = null;
  private activeStatusMode: Match3OverlayMode = 'none';
  private activeStatusHasNext = false;

  constructor(
    overlayRoot: HTMLElement,
    i18n: I18nSystem,
    callbacks: HudCallbacks,
    runeIcons: Record<ElementType, string>,
    portraitIcons: Record<PortraitKey, string>,
    crackIcons: Record<1 | 2 | 3, string>
  ) {
    this.root = overlayRoot;
    this.i18n = i18n;
    this.callbacks = callbacks;
    this.runeIcons = runeIcons;
    this.portraitIcons = portraitIcons;
    this.crackIcons = crackIcons;
    this.mount();
  }

  public getModalHost(): HTMLElement {
    return this.modalHostEl ?? this.root;
  }

  public update(snapshot: HudSnapshot): void {
    this.lastSnapshot = snapshot;
    const isSilentEternal = snapshot.eternalMode === 'silent_empty';
    const isRosyEternal = snapshot.eternalMode === 'rosy_dream';

    // Theme & Diegetic UI Decay
    this.root.dataset.theme =
      isSilentEternal || snapshot.isSilentRuin
        ? 'silent'
        : isRosyEternal
          ? 'rosy_delusion'
          : snapshot.curseTriggered || snapshot.worldId > 1
            ? 'cursed'
            : 'innocent';

    if (this.portraitBoxEl) {
      this.portraitBoxEl.hidden = isSilentEternal;
    }

    if (this.portraitImg) {
      const pKey = isRosyEternal ? 'hollow_smile' : snapshot.portraitKey;
      this.portraitImg.src = this.portraitIcons[pKey];
      this.portraitImg.alt = pKey;
    }

    if (this.portraitCrackImg) {
      const crackLevel = snapshot.portraitCrackLevel;
      if (crackLevel !== 0 && !isSilentEternal && !isRosyEternal) {
        this.portraitCrackImg.src = this.crackIcons[crackLevel];
        this.portraitCrackImg.hidden = false;
      } else {
        this.portraitCrackImg.hidden = true;
      }
    }

    const worldStages = [1, 2, 3, 4, 5].map((n) => `w${snapshot.worldId}_l${n}`);
    const curIdx = worldStages.indexOf(snapshot.levelId);
    this.chapterPips.forEach((pip, idx) => {
      const stageId = worldStages[idx];
      pip.dataset.stage = stageId;
      const isCurrent = snapshot.eternalMode === 'none' && idx === curIdx;
      const isDone =
        snapshot.eternalMode === 'none' &&
        !isCurrent &&
        (idx < curIdx ||
          (idx + 1 < worldStages.length && snapshot.unlockedLevelIds.includes(worldStages[idx + 1])) ||
          (idx === 4 &&
            (snapshot.unlockedLevelIds.includes(`w${snapshot.worldId}_mg1`) ||
              snapshot.unlockedLevelIds.includes(`w${snapshot.worldId}_choice`))));
      pip.classList.toggle('is-current', isCurrent);
      pip.classList.toggle('is-done', isDone);
    });

    if (this.movesLabelEl) {
      this.movesLabelEl.textContent = this.i18n.label(
        snapshot.curseTriggered && !isRosyEternal ? 'movesCursed' : 'movesInnocent'
      );
    }
    if (this.movesValEl) {
      this.movesValEl.textContent =
        snapshot.eternalMode !== 'none' || snapshot.isSilentRuin ? '∞' : String(snapshot.movesLeft);
    }
    if (this.scoreLabelEl) {
      this.scoreLabelEl.textContent = this.i18n.label(
        snapshot.curseTriggered && !isRosyEternal ? 'scoreCursed' : 'scoreInnocent'
      );
    }
    if (this.scoreValEl) {
      this.scoreValEl.textContent = isSilentEternal ? '—' : String(snapshot.score);
    }
    if (this.goalTextEl) {
      if (isSilentEternal) {
        this.goalTextEl.textContent = this.i18n.t({
          ar: 'اللوحة الصامتة — لا أحد يراقب',
          en: 'Silent Board — No One Remains'
        });
      } else if (isRosyEternal) {
        this.goalTextEl.textContent = this.i18n.t({
          ar: 'الحلم الوردي — كل شيء جميل!',
          en: 'Rosy Dream — Everything Is Lovely!'
        });
      } else {
        this.goalTextEl.textContent = this.formatGoals(snapshot.levelId, snapshot.goals);
      }
    }
    if (this.lowManaBadgeEl) {
      this.lowManaBadgeEl.hidden = !snapshot.lowMana || isSilentEternal;
      this.lowManaBadgeEl.textContent = this.i18n.label('lowManaWarning');
    }

    const v = snapshot.vitals;
    if (this.hpLabelEl) this.hpLabelEl.textContent = this.i18n.label('hpLabel');
    if (this.hpValEl) this.hpValEl.textContent = `${Math.round(v.hp)}`;
    if (this.hpFillEl) {
      const pct = Math.max(0, Math.min(100, (v.hp / v.maxHp) * 100));
      this.hpFillEl.style.width = `${pct}%`;
      this.hpFillEl.classList.toggle('is-critical', pct < 30);
    }

    if (this.manaLabelEl) this.manaLabelEl.textContent = this.i18n.label('manaLabel');
    if (this.manaValEl) this.manaValEl.textContent = `${Math.round(v.mana)}`;
    if (this.manaFillEl) {
      this.manaFillEl.style.width = `${Math.max(0, Math.min(100, (v.mana / v.maxMana) * 100))}%`;
    }

    if (this.fatigueLabelEl) this.fatigueLabelEl.textContent = this.i18n.label('fatigueLabel');
    if (this.fatigueValEl) this.fatigueValEl.textContent = `${Math.round(v.fatigue)}`;
    if (this.fatigueFillEl) {
      this.fatigueFillEl.style.width = `${Math.max(0, Math.min(100, (v.fatigue / v.maxFatigue) * 100))}%`;
    }

    // 2-Rune Spell Altar slots (neutral element + optional Crimson Overload highlight)
    for (let i = 0; i < 2; i++) {
      const slotEl = this.altarSlotEls[i];
      const slotState = snapshot.altarSlots[i];
      if (!slotEl) continue;
      slotEl.classList.toggle('is-charged', slotState !== null && !slotState.corrupted);
      slotEl.classList.toggle('is-crimson', Boolean(slotState?.corrupted));
      if (slotState) {
        const iconImg = document.createElement('img');
        iconImg.src = this.runeIcons[slotState.element];
        iconImg.alt = slotState.corrupted ? `${slotState.element} (Crimson)` : slotState.element;
        slotEl.replaceChildren(iconImg);
      } else {
        slotEl.textContent = '?';
      }
    }

    // Embedded non-interactive companion/synergy chips inside `.kol-altar-bar` (ZERO extra horizontal row!)
    if (this.altarCompanionWrapEl) {
      const companions = snapshot.activeCompanions ?? [];
      if (companions.length === 0 || isSilentEternal) {
        this.altarCompanionWrapEl.hidden = true;
        this.altarCompanionWrapEl.replaceChildren();
      } else {
        this.altarCompanionWrapEl.hidden = false;
        const nodes: HTMLElement[] = [];
        const divider = document.createElement('span');
        divider.className = 'kol-altar-divider';
        divider.textContent = '|';
        nodes.push(divider);

        for (const compId of companions) {
          const def = CompanionSystem.getCompanionById(compId);
          if (!def) continue;
          const chip = document.createElement('span');
          chip.className = 'kol-companion-chip';
          chip.dataset.companion = compId;
          chip.textContent = this.i18n.t(def.name);
          nodes.push(chip);
        }

        if (snapshot.repairingCurrentActive) {
          const syn = document.createElement('span');
          syn.id = 'hud-synergy-badge';
          syn.className = 'kol-synergy-chip';
          syn.textContent = '⚡';
          syn.setAttribute(
            'aria-label',
            this.i18n.t({ ar: 'توافق مجرى الإصلاح نشط', en: 'Repairing Current Synergy Active' })
          );
          nodes.push(syn);
        }

        this.altarCompanionWrapEl.replaceChildren(...nodes);
      }
    }

    // Bottom ergonomic dock (shortened Elixir label `🧪 ×3` frees ~45px horizontally on 360x640!)
    if (this.elixirBtn) {
      this.elixirBtn.textContent = `🧪 ×${v.elixirs}`;
      this.elixirBtn.disabled = v.elixirs <= 0 || snapshot.isSilentRuin || isSilentEternal;
      this.elixirBtn.setAttribute(
        'aria-label',
        this.i18n.t({ ar: 'استخدام إكسير الطاقة', en: 'Use Energy Elixir' })
      );
    }
    if (this.spellLogBtn) {
      this.spellLogBtn.textContent = `📖 ${snapshot.discoveredSpellsCount}/${snapshot.totalSpellsCount}`;
      this.spellLogBtn.setAttribute('aria-label', this.i18n.label('spellLogBtn'));
    }
    if (this.langBtn) {
      this.langBtn.textContent = this.i18n.label('langToggle');
      this.langBtn.setAttribute(
        'aria-label',
        this.i18n.t({ ar: 'تبديل اللغة إلى الإنجليزية', en: 'Switch Language to Arabic' })
      );
    }
    if (this.muteBtn) {
      this.muteBtn.textContent = snapshot.muted ? '🔇' : '🔊';
      this.muteBtn.setAttribute(
        'aria-label',
        snapshot.muted
          ? this.i18n.t({ ar: 'تفعيل الصوت', en: 'Unmute Audio' })
          : this.i18n.t({ ar: 'كتم الصوت', en: 'Mute Audio' })
      );
    }
    if (this.settingsBtn) {
      this.settingsBtn.textContent = '⚙';
      this.settingsBtn.setAttribute(
        'aria-label',
        this.i18n.t({ ar: 'الإعدادات والإيقاف', en: 'Settings & Pause' })
      );
    }

    if (this.activeBarkText && this.barkEl?.classList.contains('is-visible')) {
      this.barkEl.textContent = `«${this.i18n.t(this.activeBarkText)}»`;
    }
    if (this.activeToastText && this.toastEl?.classList.contains('is-visible')) {
      this.toastEl.textContent = this.i18n.t(this.activeToastText);
    }

    if (this.activeStatusMode !== 'none') {
      this.renderStatusModal(this.activeStatusMode, this.activeStatusHasNext);
    }
  }

  public showBark(text: LocalizedText, isWhisper = false, durationMs = 3500): void {
    if (!this.barkEl) return;
    this.activeBarkText = text;
    this.barkEl.textContent = `«${this.i18n.t(text)}»`;
    this.barkEl.classList.toggle('whisper-tremor', isWhisper);
    this.barkEl.classList.add('is-visible');

    if (this.barkTimer !== null) clearTimeout(this.barkTimer);
    this.barkTimer = setTimeout(() => {
      this.barkEl?.classList.remove('is-visible');
      this.barkEl?.classList.remove('whisper-tremor');
    }, durationMs);
  }

  public showToast(text: LocalizedText, durationMs = 2800): void {
    if (!this.toastEl) return;
    this.activeToastText = text;
    this.toastEl.textContent = this.i18n.t(text);
    this.toastEl.classList.add('is-visible');

    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl?.classList.remove('is-visible');
    }, durationMs);
  }

  public triggerPortraitGlitch(durationMs = 60): void {
    if (!this.portraitImg) return;
    this.portraitImg.classList.add('is-glitch');
    if (this.glitchTimer !== null) clearTimeout(this.glitchTimer);
    this.glitchTimer = setTimeout(() => {
      this.portraitImg?.classList.remove('is-glitch');
    }, durationMs);
  }

  public showStatusModal(mode: Match3OverlayMode, hasNextLevel = false): void {
    this.activeStatusMode = mode;
    this.activeStatusHasNext = hasNextLevel;
    if (mode === 'none') {
      this.clearStatusModal();
      return;
    }
    this.renderStatusModal(mode, hasNextLevel);
  }

  public clearStatusModal(): void {
    this.activeStatusMode = 'none';
    if (this.modalHostEl) {
      const existing = this.modalHostEl.querySelector('[data-status-modal="true"]');
      existing?.remove();
    }
  }

  public destroy(): void {
    if (this.barkTimer !== null) clearTimeout(this.barkTimer);
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    if (this.glitchTimer !== null) clearTimeout(this.glitchTimer);

    this.elixirBtn?.removeEventListener('click', this.callbacks.onUseElixir);
    this.spellLogBtn?.removeEventListener('click', this.callbacks.onOpenSpellLog);
    this.langBtn?.removeEventListener('click', this.callbacks.onToggleLanguage);
    this.muteBtn?.removeEventListener('click', this.callbacks.onToggleMute);
    this.settingsBtn?.removeEventListener('click', this.callbacks.onOpenSettings);

    this.containerEl?.remove();
    this.modalHostEl?.remove();
    this.containerEl = null;
    this.modalHostEl = null;
  }

  private mount(): void {
    this.root.replaceChildren();

    const container = document.createElement('div');
    container.className = 'kol-m3-root';
    this.containerEl = container;

    // TOP HUD WRAPPER
    const top = document.createElement('div');
    top.className = 'kol-m3-top';

    const card = document.createElement('div');
    card.className = 'kol-hud-card';

    const portraitBox = document.createElement('div');
    portraitBox.className = 'kol-portrait-box';
    const portraitImg = document.createElement('img');
    portraitImg.className = 'kol-portrait-img';
    const portraitCrackImg = document.createElement('img');
    portraitCrackImg.id = 'hud-portrait-crack';
    portraitCrackImg.className = 'kol-portrait-crack';
    portraitCrackImg.hidden = true;
    portraitCrackImg.alt = '';
    portraitBox.append(portraitImg, portraitCrackImg);
    this.portraitBoxEl = portraitBox;
    this.portraitImg = portraitImg;
    this.portraitCrackImg = portraitCrackImg;

    const mainCol = document.createElement('div');
    mainCol.className = 'kol-hud-main';

    // Row 1: Moves + Score
    const statsRow = document.createElement('div');
    statsRow.className = 'kol-hud-stats';

    const movesPill = document.createElement('div');
    movesPill.className = 'kol-stat-pill';
    const movesLabel = document.createElement('span');
    movesLabel.id = 'hud-moves-label';
    const movesVal = document.createElement('span');
    movesVal.id = 'hud-moves-val';
    movesVal.className = 'kol-tabular';
    movesPill.append(movesLabel, movesVal);
    this.movesLabelEl = movesLabel;
    this.movesValEl = movesVal;

    const scorePill = document.createElement('div');
    scorePill.className = 'kol-stat-pill';
    const scoreLabel = document.createElement('span');
    scoreLabel.id = 'hud-score-label';
    const scoreVal = document.createElement('span');
    scoreVal.id = 'hud-score-val';
    scoreVal.className = 'kol-tabular';
    scorePill.append(scoreLabel, scoreVal);
    this.scoreLabelEl = scoreLabel;
    this.scoreValEl = scoreVal;

    statsRow.append(movesPill, scorePill);

    // Row 2: Goal (lowMana badge overlays the Mana bar track below so goalRow never wraps!)
    const goalRow = document.createElement('div');
    goalRow.className = 'kol-goal-row';
    const goalText = document.createElement('span');
    goalText.id = 'hud-goal-text';
    goalText.className = 'kol-tabular';
    goalRow.append(goalText);
    this.goalTextEl = goalText;

    // Row 3: Compact 3-column Vitals
    const vitalsGrid = document.createElement('div');
    vitalsGrid.className = 'kol-hud-vitals';

    const buildVital = (fillClass: string, withLowBadge = false) => {
      const cell = document.createElement('div');
      cell.className = 'kol-vital-cell';
      const head = document.createElement('div');
      head.className = 'kol-vital-head';
      const label = document.createElement('span');
      const val = document.createElement('span');
      val.className = 'kol-tabular';
      head.append(label, val);
      const trackWrap = document.createElement('div');
      trackWrap.className = 'kol-vital-track-wrap';
      const track = document.createElement('div');
      track.className = 'kol-vital-track';
      const fill = document.createElement('div');
      fill.className = `kol-vital-fill ${fillClass}`;
      track.append(fill);
      trackWrap.append(track);
      let badge: HTMLSpanElement | null = null;
      if (withLowBadge) {
        badge = document.createElement('span');
        badge.id = 'hud-low-mana';
        badge.className = 'kol-low-mana-badge';
        badge.hidden = true;
        trackWrap.append(badge);
      }
      cell.append(head, trackWrap);
      return { cell, label, val, fill, badge };
    };

    const hp = buildVital('kol-fill-hp');
    const mana = buildVital('kol-fill-mana', true);
    const fatigue = buildVital('kol-fill-fatigue');

    this.hpLabelEl = hp.label;
    this.hpValEl = hp.val;
    this.hpFillEl = hp.fill;
    this.manaLabelEl = mana.label;
    this.manaValEl = mana.val;
    this.manaFillEl = mana.fill;
    this.lowManaBadgeEl = mana.badge;
    this.fatigueLabelEl = fatigue.label;
    this.fatigueValEl = fatigue.val;
    this.fatigueFillEl = fatigue.fill;

    vitalsGrid.append(hp.cell, mana.cell, fatigue.cell);

    // Compact 5-stage progress strip for current world (l1..l5)
    const chProgress = document.createElement('div');
    chProgress.id = 'hud-ch1-progress';
    chProgress.className = 'kol-ch-progress';
    this.chapterPips = [1, 2, 3, 4, 5].map((n) => {
      const pip = document.createElement('span');
      pip.className = 'kol-ch-pip';
      pip.dataset.stage = `w1_l${n}`;
      chProgress.append(pip);
      return pip;
    });

    mainCol.append(statsRow, goalRow, vitalsGrid, chProgress);
    card.append(portraitBox, mainCol);

    // 2-Rune Spell Altar Bar
    const altarBar = document.createElement('div');
    altarBar.id = 'hud-altar-bar';
    altarBar.className = 'kol-altar-bar';
    const slot0 = document.createElement('div');
    slot0.id = 'hud-altar-slot-0';
    slot0.className = 'kol-altar-slot';
    slot0.textContent = '?';
    const star = document.createElement('span');
    star.textContent = '✦';
    const slot1 = document.createElement('div');
    slot1.id = 'hud-altar-slot-1';
    slot1.className = 'kol-altar-slot';
    slot1.textContent = '?';
    const companionWrap = document.createElement('div');
    companionWrap.id = 'hud-companion-chips';
    companionWrap.className = 'kol-altar-companions';
    companionWrap.hidden = true;
    altarBar.append(slot0, star, slot1, companionWrap);
    this.altarSlotEls = [slot0, slot1];
    this.altarCompanionWrapEl = companionWrap;

    top.append(card, altarBar);

    // Floating Princess Live Bark Bubble & Toast
    const bark = document.createElement('div');
    bark.id = 'hud-princess-bark';
    bark.className = 'kol-bark-bubble';
    bark.setAttribute('role', 'status');
    this.barkEl = bark;

    const toast = document.createElement('div');
    toast.id = 'hud-spell-toast';
    toast.className = 'kol-toast';
    toast.setAttribute('role', 'status');
    this.toastEl = toast;

    // BOTTOM ERGONOMIC DOCK (below 8x8 board)
    const dock = document.createElement('div');
    dock.className = 'kol-m3-dock';

    const elixirBtn = document.createElement('button');
    elixirBtn.type = 'button';
    elixirBtn.id = 'btn-elixir';
    elixirBtn.className = 'kol-dock-btn kol-dock-wide kol-tabular';
    elixirBtn.addEventListener('click', this.callbacks.onUseElixir);
    this.elixirBtn = elixirBtn;

    const spellLogBtn = document.createElement('button');
    spellLogBtn.type = 'button';
    spellLogBtn.id = 'btn-spell-log';
    spellLogBtn.className = 'kol-dock-btn kol-tabular';
    spellLogBtn.addEventListener('click', this.callbacks.onOpenSpellLog);
    this.spellLogBtn = spellLogBtn;

    const langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.id = 'btn-lang-toggle';
    langBtn.className = 'kol-dock-btn';
    langBtn.addEventListener('click', this.callbacks.onToggleLanguage);
    this.langBtn = langBtn;

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.id = 'btn-mute-toggle';
    muteBtn.className = 'kol-dock-btn';
    muteBtn.addEventListener('click', this.callbacks.onToggleMute);
    this.muteBtn = muteBtn;

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.id = 'btn-settings';
    settingsBtn.className = 'kol-dock-btn';
    settingsBtn.addEventListener('click', this.callbacks.onOpenSettings);
    this.settingsBtn = settingsBtn;

    dock.append(elixirBtn, spellLogBtn, langBtn, muteBtn, settingsBtn);

    const modalHost = document.createElement('div');
    modalHost.id = 'hud-modal-host';
    this.modalHostEl = modalHost;

    container.append(top, bark, toast, dock);
    this.root.append(container, modalHost);
  }

  private renderStatusModal(mode: Match3OverlayMode, hasNextLevel: boolean): void {
    this.clearStatusModal();
    if (!this.modalHostEl) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'kol-modal-backdrop';
    backdrop.dataset.statusModal = 'true';

    const card = document.createElement('div');
    card.className = 'kol-modal-card';

    const title = document.createElement('h2');
    title.className = 'kol-modal-title';

    const body = document.createElement('p');
    body.className = 'kol-spell-note';
    body.style.fontSize = '13px';

    const actions = document.createElement('div');
    actions.className = 'kol-settings-group';

    const addBtn = (text: string, onClick: () => void, variant?: 'active' | 'danger') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `kol-action-btn${variant === 'active' ? ' is-active' : variant === 'danger' ? ' is-danger' : ''}`;
      b.textContent = text;
      b.addEventListener('click', onClick);
      actions.append(b);
    };

    if (mode === 'paused') {
      title.textContent = this.i18n.t({ ar: 'إيقاف مؤقت', en: 'Paused' });
      body.textContent = this.i18n.t({
        ar: 'حُفظ وقت الجلسة تلقائياً. يمكنك المتابعة أو فتح خريطة العوالم.',
        en: 'Session timestamp saved automatically. Resume or open the World Map.'
      });
      addBtn(this.i18n.label('continue'), this.callbacks.onResume, 'active');
      addBtn(this.i18n.label('retry'), this.callbacks.onRestart);
      addBtn(this.i18n.t({ ar: 'خريطة العوالم', en: 'World Map' }), this.callbacks.onOpenWorldMap);
      addBtn(this.i18n.t({ ar: 'الإعدادات والمختبر', en: 'Settings & Lab' }), this.callbacks.onOpenSettings);
      addBtn(this.i18n.t({ ar: 'شاشة العنوان', en: 'Title Screen' }), this.callbacks.onReturnTitle);
    } else if (mode === 'level_complete') {
      title.textContent = this.i18n.t({ ar: 'اكتملت المرحلة!', en: 'Stage Complete!' });
      body.textContent = hasNextLevel
        ? this.i18n.t({
            ar: 'انفتحت المحطة التالية في مساركِ عبر المملكة.',
            en: 'The next station on your journey through the realm is unlocked.'
          })
        : this.i18n.t({
            ar: 'أتممتِ هذه المحطة! يمكنكِ العودة لخريطة العوالم أو الإعادة.',
            en: 'Stage cleared! Return to the World Map or replay.'
          });
      if (hasNextLevel) {
        addBtn(this.i18n.label('next'), this.callbacks.onNextLevel, 'active');
      }
      addBtn(this.i18n.t({ ar: 'خريطة العوالم', en: 'World Map' }), this.callbacks.onOpenWorldMap);
      addBtn(this.i18n.label('retry'), this.callbacks.onRestart);
    } else if (mode === 'stage_collapse') {
      title.textContent = this.i18n.label('collapseTitle');
      body.textContent = this.i18n.label('collapseBody');
      if (this.lastSnapshot && this.lastSnapshot.vitals.elixirs > 0) {
        addBtn(
          `🧪 ${this.i18n.label('elixirBtn')} (×${this.lastSnapshot.vitals.elixirs})`,
          this.callbacks.onUseElixir
        );
      }
      addBtn(this.i18n.label('retry'), this.callbacks.onRestart, 'active');
      addBtn(this.i18n.t({ ar: 'خريطة العوالم', en: 'World Map' }), this.callbacks.onOpenWorldMap);
      addBtn(this.i18n.t({ ar: 'شاشة العنوان', en: 'Title Screen' }), this.callbacks.onReturnTitle);
    } else if (mode === 'game_over_silent') {
      title.textContent = this.i18n.t({
        ar: 'نهاية الفناء الصامت',
        en: 'The Silent Ruin'
      });
      body.textContent = this.i18n.t({
        ar: 'انطفأ آخر نفس في الساحة الحجرية... يمكنك الاستمرار في تحريك الأحجار إن أردت، لكن لا أحد سيصفّق لك بعد الآن.',
        en: 'The final breath faded across the stone courtyard... you may keep sliding stones if you wish, yet no one remains to applaud.'
      });
      addBtn(
        this.i18n.t({ ar: 'مواصلة التحريك بصمت', en: 'Keep Sliding in Silence' }),
        this.callbacks.onContinueSilent
      );
      addBtn(
        this.i18n.t({ ar: 'بدء جلسة جديدة', en: 'Reset & Start Anew' }),
        this.callbacks.onResetSave,
        'danger'
      );
    }

    card.append(title, body, actions);
    backdrop.append(card);
    this.modalHostEl.append(backdrop);
  }

  private formatGoals(levelId: string, goals: GoalProgressItem[]): string {
    const parts = goals.map((g) => {
      if (g.goal.kind === 'score') {
        return `★ ${g.current}/${g.target}`;
      }
      if (g.goal.kind === 'break_question_box') {
        return `[?] ${g.current}/${g.target}`;
      }
      if (g.goal.kind === 'collect_element' && g.goal.element) {
        const normEl = normalizeElementId(g.goal.element);
        const name = this.i18n.t(ELEMENT_BY_ID[normEl].name);
        return `${name} ${g.current}/${g.target}`;
      }
      if (g.goal.kind === 'clear_obstacle' && g.goal.obstacle && g.goal.obstacle !== 'none') {
        const obName = this.i18n.t(OBSTACLE_LABELS[g.goal.obstacle]);
        return `${obName} ${g.current}/${g.target}`;
      }
      return `${g.current}/${g.target}`;
    });

    return `${levelId.toUpperCase()} • ${parts.join(' | ')}`;
  }
}
