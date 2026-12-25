import { GRIMOIRE_RULES } from '../config/balance';
import { isRuntimeDevLabEnabled } from '../config/runtimeFlags';
import type { I18nSystem } from '../core/I18nSystem';
import type { SpellLogSystem } from '../core/SpellLogSystem';
import type { ElementType, EndingId, GameSaveData, GrimoireRule } from '../types/gameTypes';

export interface SettingsModalCallbacks {
  onClose: () => void;
  onToggleLanguage: () => void;
  onToggleMuteSfx: () => void;
  onToggleMuteMusic: () => void;
  onToggleReducedMotion: () => void;
  onJumpLevel: (levelId: string) => void;
  onSimulate24h: () => void;
  onToggleBloodDebug: () => void;
  onOpenWorldMap: () => void;
  onOpenChoice: (choiceLevelId: string) => void;
  onLaunchMiniGame: (mgId: 'w1_mg1' | 'w2_mg1' | 'w3_mg1' | 'w4_mg1') => void;
  onPreviewEnding: (endingId: EndingId) => void;
  onResetSave: () => void;
}

const VALID_ELEMENTS: ReadonlySet<string> = new Set<ElementType>([
  'SUN_CIRCLE',
  'LEAF_DIAMOND',
  'FROST_HEX',
  'FLAME_TRIANGLE',
  'SHADOW_CRESCENT',
  'BLOOD_SIGIL'
]);

const SINGLE_TOKEN_ELEMENT: Record<string, { element: ElementType; badge: string }> = {
  SUN_CIRCLE_5: { element: 'SUN_CIRCLE', badge: '×5' },
  FROST_HEX_4: { element: 'FROST_HEX', badge: '×4' },
  SHADOW_CRESCENT_3: { element: 'SHADOW_CRESCENT', badge: '×3' },
  BLOOD_SIGIL_3: { element: 'BLOOD_SIGIL', badge: '×3' }
};

export class SpellLogModal {
  private readonly host: HTMLElement;
  private readonly i18n: I18nSystem;
  private readonly spellLog: SpellLogSystem;
  private readonly runeIcons: Record<ElementType, string>;

  private backdropEl: HTMLDivElement | null = null;
  private activeKind: 'none' | 'spell_log' | 'settings' = 'none';
  private saveDataRef: GameSaveData | null = null;
  private settingsCallbacks: SettingsModalCallbacks | null = null;
  private onCloseSpellLog: (() => void) | null = null;
  private resetConfirmPending = false;
  private resetConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private devCountersOpen = false;

  constructor(
    host: HTMLElement,
    i18n: I18nSystem,
    spellLog: SpellLogSystem,
    runeIcons: Record<ElementType, string>
  ) {
    this.host = host;
    this.i18n = i18n;
    this.spellLog = spellLog;
    this.runeIcons = runeIcons;
  }

  public isOpen(): boolean {
    return this.activeKind !== 'none';
  }

  public openSpellLog(onClose: () => void): void {
    this.close();
    this.activeKind = 'spell_log';
    this.onCloseSpellLog = onClose;
    this.renderSpellLog();
  }

  public openSettings(saveData: GameSaveData, callbacks: SettingsModalCallbacks): void {
    this.close();
    this.activeKind = 'settings';
    this.saveDataRef = saveData;
    this.settingsCallbacks = callbacks;
    this.resetConfirmPending = false;
    this.renderSettings();
  }

  public refresh(): void {
    if (this.activeKind === 'spell_log') {
      this.renderSpellLog();
    } else if (this.activeKind === 'settings') {
      this.renderSettings();
    }
  }

  public close(): void {
    if (this.resetConfirmTimer !== null) {
      clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
    this.resetConfirmPending = false;
    this.backdropEl?.remove();
    this.backdropEl = null;
    this.activeKind = 'none';
  }

  private renderSpellLog(): void {
    this.backdropEl?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'spell-log-modal';
    backdrop.className = 'kol-modal-backdrop';
    this.backdropEl = backdrop;

    const card = document.createElement('div');
    card.className = 'kol-modal-card';

    const header = document.createElement('div');
    header.className = 'kol-modal-header';

    const title = document.createElement('h2');
    title.className = 'kol-modal-title kol-tabular';
    title.textContent = `${this.i18n.label('spellLogBtn')} (${this.spellLog.getDiscoveredCount()}/${this.spellLog.getTotalRulesCount()})`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-close-spell-log';
    closeBtn.className = 'kol-modal-close';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', this.i18n.label('close'));
    closeBtn.addEventListener('click', () => {
      const cb = this.onCloseSpellLog;
      this.close();
      cb?.();
    });

    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'kol-modal-body';

    if (this.spellLog.getDiscoveredCount() === 0) {
      const emptyNote = document.createElement('p');
      emptyNote.className = 'kol-spell-note';
      emptyNote.textContent = this.i18n.label('spellLogEmpty');
      body.append(emptyNote);
    }

    // Group rules strictly into the 4 chapters — undiscovered rules stay silent "؟؟؟"
    const chapters = new Map<string, { label: string; rules: GrimoireRule[] }>();
    for (const rule of GRIMOIRE_RULES) {
      const key = rule.chapter.en;
      if (!chapters.has(key)) {
        chapters.set(key, { label: this.i18n.t(rule.chapter), rules: [] });
      }
      chapters.get(key)!.rules.push(rule);
    }

    for (const chapter of chapters.values()) {
      const block = document.createElement('div');
      block.className = 'kol-chapter-block';

      const chTitle = document.createElement('div');
      chTitle.className = 'kol-chapter-title';
      chTitle.textContent = chapter.label;
      block.append(chTitle);

      for (const rule of chapter.rules) {
        const entry = this.spellLog.getEntry(rule.ruleId);
        const row = document.createElement('div');
        row.className = `kol-spell-row${entry ? '' : ' is-locked'}`;

        if (!entry) {
          // Strict Zero-Tutorial Discovery: show ONLY silent "؟؟؟" without revealing formula or hint!
          const head = document.createElement('div');
          head.className = 'kol-spell-head';
          head.textContent = '؟؟؟';
          row.append(head);
        } else {
          const head = document.createElement('div');
          head.className = 'kol-spell-head';

          const left = document.createElement('div');
          left.className = 'kol-spell-formula';
          left.replaceChildren(...this.buildFormulaNodes(rule.formula));

          const titleSpan = document.createElement('span');
          titleSpan.textContent = this.i18n.t(rule.title);

          const countSpan = document.createElement('span');
          countSpan.className = 'kol-tabular';
          countSpan.style.color = '#fbbf24';
          countSpan.textContent = `×${entry.count}`;

          head.append(left, titleSpan, countSpan);

          const note = document.createElement('p');
          note.className = 'kol-spell-note';
          note.textContent = `«${this.i18n.t(rule.princessNote)}»`;

          row.append(head, note);
        }

        block.append(row);
      }

      body.append(block);
    }

    card.append(header, body);
    backdrop.append(card);
    this.host.append(backdrop);
  }

  private renderSettings(): void {
    this.backdropEl?.remove();
    const saveData = this.saveDataRef;
    const cb = this.settingsCallbacks;
    if (!saveData || !cb) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'settings-modal';
    backdrop.className = 'kol-modal-backdrop';
    this.backdropEl = backdrop;

    const card = document.createElement('div');
    card.className = 'kol-modal-card';

    const header = document.createElement('div');
    header.className = 'kol-modal-header';

    const devEnabled = isRuntimeDevLabEnabled();

    const title = document.createElement('h2');
    title.className = 'kol-modal-title';
    title.textContent = devEnabled
      ? this.i18n.t({
          ar: 'الإعدادات ومختبر التطوير (Dev)',
          en: 'Settings & Dev Lab'
        })
      : this.i18n.t({
          ar: 'الإعدادات',
          en: 'Settings'
        });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-close-settings';
    closeBtn.className = 'kol-modal-close';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', this.i18n.label('close'));
    closeBtn.addEventListener('click', () => {
      this.close();
      cb.onClose();
    });

    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'kol-modal-body';

    // Section 1: Preferences (Language, SFX, Music, Reduced Motion)
    const prefsGroup = document.createElement('div');
    prefsGroup.className = 'kol-settings-group';

    const makeToggleBtn = (id: string, text: string, active: boolean, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = id;
      btn.className = `kol-action-btn${active ? ' is-active' : ''}`;
      btn.textContent = text;
      btn.addEventListener('click', onClick);
      return btn;
    };

    const row1 = document.createElement('div');
    row1.className = 'kol-settings-row';
    const langBtn = makeToggleBtn(
      'btn-settings-lang',
      this.i18n.t({ ar: 'اللغة: العربية (تبديل إلى EN)', en: 'Language: English (Switch to عربي)' }),
      false,
      () => {
        cb.onToggleLanguage();
        this.refresh();
      }
    );
    langBtn.style.flex = '1';
    row1.append(langBtn);

    const row2 = document.createElement('div');
    row2.className = 'kol-settings-row';
    const sfxBtn = makeToggleBtn(
      'btn-settings-sfx',
      this.i18n.t({
        ar: saveData.settings.mutedSfx ? 'المؤثرات: صامت' : 'المؤثرات: مفعل',
        en: saveData.settings.mutedSfx ? 'SFX: Muted' : 'SFX: On'
      }),
      !saveData.settings.mutedSfx,
      () => {
        cb.onToggleMuteSfx();
        this.refresh();
      }
    );
    sfxBtn.style.flex = '1';

    const musicBtn = makeToggleBtn(
      'btn-settings-music',
      this.i18n.t({
        ar: saveData.settings.mutedMusic ? 'الموسيقى: صامت' : 'الموسيقى: مفعل',
        en: saveData.settings.mutedMusic ? 'Music: Muted' : 'Music: On'
      }),
      !saveData.settings.mutedMusic,
      () => {
        cb.onToggleMuteMusic();
        this.refresh();
      }
    );
    musicBtn.style.flex = '1';
    row2.append(sfxBtn, musicBtn);

    const motionBtn = makeToggleBtn(
      'btn-settings-motion',
      this.i18n.t({
        ar: saveData.settings.reducedMotion ? 'تقليل الحركة: مفعل' : 'تقليل الحركة: متوقف',
        en: saveData.settings.reducedMotion ? 'Reduced Motion: On' : 'Reduced Motion: Off'
      }),
      saveData.settings.reducedMotion,
      () => {
        cb.onToggleReducedMotion();
        if (typeof document !== 'undefined') {
          document.documentElement.dataset.reducedMotion = saveData.settings.reducedMotion
            ? 'true'
            : 'false';
        }
        this.refresh();
      }
    );

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.id = 'btn-reset-save';
    resetBtn.className = 'kol-action-btn is-danger';
    resetBtn.textContent = this.resetConfirmPending
      ? this.i18n.t({
          ar: 'اضغط مجدداً لتأكيد تصفير الحفظ!',
          en: 'Click again to confirm full reset!'
        })
      : this.i18n.t({
          ar: 'بدء جلسة جديدة (Reset Save)',
          en: 'Start Fresh Session (Reset Save)'
        });
    resetBtn.addEventListener('click', () => {
      if (!this.resetConfirmPending) {
        this.resetConfirmPending = true;
        this.refresh();
        if (this.resetConfirmTimer !== null) clearTimeout(this.resetConfirmTimer);
        this.resetConfirmTimer = setTimeout(() => {
          this.resetConfirmPending = false;
          if (this.activeKind === 'settings') this.refresh();
        }, 4000);
        return;
      }
      this.close();
      cb.onResetSave();
    });

    prefsGroup.append(row1, row2, motionBtn, resetBtn);
    body.append(prefsGroup);

    if (!devEnabled) {
      card.append(header, body);
      backdrop.append(card);
      this.host.append(backdrop);
      return;
    }

    // --- DEV LAB SECTIONS (Hidden in production unless ?dev=1 or Vite dev) ---

    // Section 2: Quick Jump to W1 Levels (w1_l1 .. w1_l5)
    const jumpBlock = document.createElement('div');
    jumpBlock.className = 'kol-chapter-block';
    const jumpTitle = document.createElement('div');
    jumpTitle.className = 'kol-chapter-title';
    jumpTitle.textContent = this.i18n.t({
      ar: 'القفز السريع لمراحل الفصل الأول',
      en: 'Quick Stage Jump (Chapter 1)'
    });
    const pills = document.createElement('div');
    pills.className = 'kol-level-pills';
    for (const lvl of ['w1_l1', 'w1_l2', 'w1_l3', 'w1_l4', 'w1_l5']) {
      const btn = makeToggleBtn(
        `btn-jump-${lvl}`,
        lvl.replace('w1_', '').toUpperCase(),
        saveData.currentLevelId === lvl,
        () => {
          this.close();
          cb.onJumpLevel(lvl);
        }
      );
      btn.style.padding = '6px 4px';
      pills.append(btn);
    }
    jumpBlock.append(jumpTitle, pills);

    // Section 3: Rough Prototype Lab (+24h & BLOOD_SIGIL)
    const labBlock = document.createElement('div');
    labBlock.className = 'kol-chapter-block';
    const labTitle = document.createElement('div');
    labTitle.className = 'kol-chapter-title';
    labTitle.textContent = this.i18n.t({
      ar: 'مختبر التجربة النفسية',
      en: 'Psychological Sandbox Controls'
    });

    const sim24Btn = makeToggleBtn(
      'btn-sim-24h',
      this.i18n.t({
        ar: 'محاكاة مرور 24 ساعة (+24h)',
        en: 'Simulate +24h Offline'
      }),
      false,
      () => {
        this.close();
        cb.onSimulate24h();
      }
    );

    const bloodBtn = makeToggleBtn(
      'btn-toggle-blood',
      this.i18n.t({
        ar: saveData.bloodDebugEnabled
          ? 'الختم القرمزي (BLOOD_SIGIL): مفعل ✓'
          : 'تفعيل الختم القرمزي (BLOOD_SIGIL)',
        en: saveData.bloodDebugEnabled
          ? 'Crimson Seal (BLOOD_SIGIL): ON ✓'
          : 'Enable Crimson Seal (BLOOD_SIGIL)'
      }),
      saveData.bloodDebugEnabled,
      () => {
        cb.onToggleBloodDebug();
        this.refresh();
      }
    );

    labBlock.append(labTitle, sim24Btn, bloodBtn);

    // Section 4: Collapsible Hidden Narrative Counters (Dev Tester Only)
    const devDetails = document.createElement('details');
    devDetails.id = 'dev-narrative-details';
    devDetails.className = 'kol-dev-details';
    devDetails.open = this.devCountersOpen;
    devDetails.addEventListener('toggle', () => {
      this.devCountersOpen = devDetails.open;
    });

    const devSummary = document.createElement('summary');
    devSummary.id = 'btn-toggle-dev-counters';
    devSummary.textContent = this.i18n.t({
      ar: 'مختبر العدادات المخفية (Dev) ▾',
      en: 'Hidden Narrative Counters (Dev) ▾'
    });

    const n = saveData.narrative;
    const crackLevel =
      n.soul <= 20 || n.deaths >= 9
        ? 3
        : n.soul <= 45 || n.deaths >= 6
          ? 2
          : n.soul <= 70 || n.deaths >= 3
            ? 1
            : 0;

    const devGrid = document.createElement('div');
    devGrid.className = 'kol-dev-grid kol-tabular';
    const kvPairs: Array<[string, string | number]> = [
      ['soul', n.soul],
      ['sanity', n.sanity],
      ['knowledge', n.knowledge],
      ['deaths', n.deaths],
      ['forbidden', n.forbiddenMerges],
      ['mercy', n.mercyChoices],
      ['leave', n.leaveChoices],
      ['motherEcho', n.motherEchoUsed ? '✓' : '—'],
      ['crackLvl', crackLevel],
      ['w1_ch', saveData.chapterChoicesMade.w1_choice ?? '—'],
      ['w4_ch', saveData.chapterChoicesMade.w4_choice ?? '—']
    ];
    for (const [k, val] of kvPairs) {
      const cell = document.createElement('div');
      cell.className = 'kol-dev-kv';
      cell.dataset.devKey = k;
      const kSpan = document.createElement('span');
      kSpan.textContent = k;
      const vSpan = document.createElement('strong');
      vSpan.textContent = String(val);
      cell.append(kSpan, vSpan);
      devGrid.append(cell);
    }

    // World Map direct button (Dev)
    const openMapBtn = makeToggleBtn(
      'btn-open-world-map',
      this.i18n.t({
        ar: 'فتح خريطة العوالم (WorldMapScene)',
        en: 'Open World Map (WorldMapScene)'
      }),
      false,
      () => {
        this.close();
        cb.onOpenWorldMap();
      }
    );
    openMapBtn.style.width = '100%';
    openMapBtn.style.marginTop = '8px';

    // Quick World 2-4 Jumps (w2_l1, w3_l1, w4_l1)
    const worldsTitle = document.createElement('div');
    worldsTitle.className = 'kol-chapter-title';
    worldsTitle.style.marginTop = '8px';
    worldsTitle.textContent = this.i18n.t({
      ar: 'القفز إلى العوالم 2–4',
      en: 'Jump to Worlds 2–4'
    });

    const worldsGrid = document.createElement('div');
    worldsGrid.style.display = 'grid';
    worldsGrid.style.gridTemplateColumns = 'repeat(3, 1fr)';
    worldsGrid.style.gap = '6px';
    worldsGrid.style.marginTop = '6px';

    const worldJumps: Array<{ id: string; ar: string; en: string }> = [
      { id: 'w2_l1', ar: 'W2 (جليد)', en: 'W2 (Ice)' },
      { id: 'w3_l1', ar: 'W3 (أقفال)', en: 'W3 (Lock)' },
      { id: 'w4_l1', ar: 'W4 (رمل)', en: 'W4 (Sand)' }
    ];
    for (const wj of worldJumps) {
      const b = makeToggleBtn(
        `btn-jump-${wj.id}`,
        this.i18n.t({ ar: wj.ar, en: wj.en }),
        saveData.currentLevelId === wj.id,
        () => {
          this.close();
          cb.onJumpLevel(wj.id);
        }
      );
      b.style.fontSize = '11px';
      b.style.padding = '6px 4px';
      worldsGrid.append(b);
    }

    // All 4 Chapter Choices (w1_choice .. w4_choice)
    const choicesTitle = document.createElement('div');
    choicesTitle.className = 'kol-chapter-title';
    choicesTitle.style.marginTop = '8px';
    choicesTitle.textContent = this.i18n.t({
      ar: 'فتح قرارات الفصول (w1..w4_choice)',
      en: 'Open Chapter Choices (w1..w4_choice)'
    });

    const choicesGrid = document.createElement('div');
    choicesGrid.style.display = 'grid';
    choicesGrid.style.gridTemplateColumns = 'repeat(2, 1fr)';
    choicesGrid.style.gap = '6px';
    choicesGrid.style.marginTop = '6px';

    for (const chId of ['w1_choice', 'w2_choice', 'w3_choice', 'w4_choice'] as const) {
      const b = makeToggleBtn(
        `btn-open-${chId.replace('_', '-')}`,
        chId,
        false,
        () => {
          this.close();
          cb.onOpenChoice(chId);
        }
      );
      b.style.fontSize = '11px';
      b.style.padding = '6px 6px';
      choicesGrid.append(b);
    }

    // Quick Mini-Game Launcher (w1_mg1 .. w4_mg1)
    const mgTitle = document.createElement('div');
    mgTitle.className = 'kol-chapter-title';
    mgTitle.style.marginTop = '8px';
    mgTitle.textContent = this.i18n.t({
      ar: 'مختبر أحداث النجاة (Matter.js)',
      en: 'Survival Mini-Games Lab (Matter.js)'
    });

    const mgGrid = document.createElement('div');
    mgGrid.style.display = 'grid';
    mgGrid.style.gridTemplateColumns = 'repeat(2, 1fr)';
    mgGrid.style.gap = '6px';
    mgGrid.style.marginTop = '6px';

    const mgDefs: Array<{ id: 'w1_mg1' | 'w2_mg1' | 'w3_mg1' | 'w4_mg1'; ar: string; en: string }> = [
      { id: 'w1_mg1', ar: 'w1: طباشير الختم', en: 'w1: Runic Chalk' },
      { id: 'w2_mg1', ar: 'w2: رماد الأرشيف', en: 'w2: Archive Ash' },
      { id: 'w3_mg1', ar: 'w3: سلاسل الأسوار', en: 'w3: Rampart Chains' },
      { id: 'w4_mg1', ar: 'w4: حصر المرآة', en: 'w4: Mirror Trap' }
    ];

    for (const def of mgDefs) {
      const b = makeToggleBtn(
        `btn-launch-${def.id}`,
        this.i18n.t({ ar: def.ar, en: def.en }),
        false,
        () => {
          this.close();
          cb.onLaunchMiniGame(def.id);
        }
      );
      b.style.fontSize = '11px';
      b.style.padding = '6px 6px';
      mgGrid.append(b);
    }

    // Direct 4-Endings Preview Launcher (Dev Only)
    const endingsTitle = document.createElement('div');
    endingsTitle.className = 'kol-chapter-title';
    endingsTitle.style.marginTop = '8px';
    endingsTitle.textContent = this.i18n.t({
      ar: 'معاينة النهايات الأربع (EndingScene)',
      en: 'Preview All 4 Endings (EndingScene)'
    });

    const endingsGrid = document.createElement('div');
    endingsGrid.style.display = 'grid';
    endingsGrid.style.gridTemplateColumns = 'repeat(2, 1fr)';
    endingsGrid.style.gap = '6px';
    endingsGrid.style.marginTop = '6px';

    const endingDefs: Array<{ id: EndingId; ar: string; en: string }> = [
      { id: 'ending_death_silent', ar: '1. الفناء الصامت', en: '1. Silent Ruin' },
      { id: 'ending_rosy_delusion', ar: '2. الوهم الوردي', en: '2. Rosy Illusion' },
      { id: 'ending_sovereign_redress', ar: '3. العرش والعدل', en: '3. Crown of Redress' },
      { id: 'ending_free_departure', ar: '4. الرحيل الحر', en: '4. Free Departure' }
    ];
    for (const ed of endingDefs) {
      const b = makeToggleBtn(
        `btn-preview-${ed.id}`,
        this.i18n.t({ ar: ed.ar, en: ed.en }),
        false,
        () => {
          this.close();
          cb.onPreviewEnding(ed.id);
        }
      );
      b.style.fontSize = '11px';
      b.style.padding = '6px 6px';
      endingsGrid.append(b);
    }

    devDetails.append(
      devSummary,
      devGrid,
      openMapBtn,
      worldsTitle,
      worldsGrid,
      choicesTitle,
      choicesGrid,
      mgTitle,
      mgGrid,
      endingsTitle,
      endingsGrid
    );

    body.append(jumpBlock, labBlock, devDetails);
    card.append(header, body);
    backdrop.append(card);
    this.host.append(backdrop);
  }

  private buildFormulaNodes(formula: string[]): Node[] {
    const makeIcon = (element: ElementType, altText: string): HTMLImageElement => {
      const img = document.createElement('img');
      img.src = this.runeIcons[element];
      img.alt = altText;
      return img;
    };
    const makeSpan = (text: string): HTMLSpanElement => {
      const span = document.createElement('span');
      span.textContent = text;
      return span;
    };

    if (formula.length === 2 && VALID_ELEMENTS.has(formula[0]) && VALID_ELEMENTS.has(formula[1])) {
      const a = formula[0] as ElementType;
      const b = formula[1] as ElementType;
      return [makeIcon(a, a), makeSpan('+'), makeIcon(b, b)];
    }
    if (formula.length === 1) {
      const token = formula[0];
      if (token === 'SEQ_LEAF_THEN_SUN') {
        return [makeIcon('LEAF_DIAMOND', 'LEAF'), makeSpan('→'), makeIcon('SUN_CIRCLE', 'SUN')];
      }
      const single = SINGLE_TOKEN_ELEMENT[token];
      if (single) {
        return [makeIcon(single.element, single.element), makeSpan(single.badge)];
      }
    }
    return [makeSpan(formula.join(' + '))];
  }
}
