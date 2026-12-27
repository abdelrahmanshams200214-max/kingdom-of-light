import { GRIMOIRE_RULES } from '../config/balance';
import { isRuntimeDevLabEnabled } from '../config/runtimeFlags';
import type { I18nSystem } from '../core/I18nSystem';
import type { SpellLogSystem } from '../core/SpellLogSystem';
import { DiarySystem } from '../core/world/DiarySystem';
import { isElementV2, migrateLegacyElement } from '../magic/ElementSystem';
import type {
  ElementType,
  EndingId,
  GameSaveData,
  GrimoireRule,
  LocalizedText
} from '../types/gameTypes';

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

const LEGACY_ARCHIVE_META: Record<string, { title: LocalizedText; note: LocalizedText }> = {
  legacy_echo_of_dawn: {
    title: { ar: 'صدى الفجر المتتابع (إرث)', en: 'Echo of Dawn (Legacy)' },
    note: {
      ar: 'أثرٌ قديم من سجل الحديقة الأولى؛ تتابعُ الأرض والنور تركَ صدىً مضيئاً في الذاكرة.',
      en: 'An older trace from the first garden ledger; earth followed by light left a luminous echo.'
    }
  },
  legacy_crimson_strike: {
    title: { ar: 'ضربة الختم القرمزي (إرث)', en: 'Crimson Seal Strike (Legacy)' },
    note: {
      ar: 'ندبةٌ محفوظة من عهد النقش القرمزي المنفرد قبل كشف أصل العناصر المحايدة.',
      en: 'A preserved scar from the era of the lone crimson sigil before neutral elements were understood.'
    }
  }
};

export class SpellLogModal {
  private readonly host: HTMLElement;
  private readonly i18n: I18nSystem;
  private readonly spellLog: SpellLogSystem;
  private readonly runeIcons: Record<ElementType, string>;

  private backdropEl: HTMLDivElement | null = null;
  private activeKind: 'none' | 'spell_log' | 'settings' = 'none';
  private activeSpellLogTab: 'spells' | 'diary' = 'spells';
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

  public openSpellLog(
    onClose: () => void,
    saveData?: GameSaveData | null,
    initialTab: 'spells' | 'diary' = 'spells'
  ): void {
    this.close();
    this.activeKind = 'spell_log';
    this.activeSpellLogTab = initialTab;
    this.onCloseSpellLog = onClose;
    if (saveData !== undefined) {
      this.saveDataRef = saveData;
    }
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
    title.textContent =
      this.activeSpellLogTab === 'diary'
        ? this.i18n.t({ ar: 'يوميات ليلى', en: 'Layla’s Diary' })
        : `${this.i18n.label('spellLogBtn')} (${this.spellLog.getDiscoveredCount()}/${this.spellLog.getTotalRulesCount()})`;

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

    // Lightweight 2-tab bar (Spells / 3-Layer Diary) inside SpellLogModal — zero extra HUD row!
    const tabBar = document.createElement('div');
    tabBar.className = 'kol-modal-tabs';
    tabBar.setAttribute('role', 'tablist');

    const spellsTabBtn = document.createElement('button');
    spellsTabBtn.type = 'button';
    spellsTabBtn.id = 'tab-spell-log';
    spellsTabBtn.className = `kol-modal-tab-btn${this.activeSpellLogTab === 'spells' ? ' is-active' : ''}`;
    spellsTabBtn.setAttribute('role', 'tab');
    spellsTabBtn.setAttribute('aria-selected', String(this.activeSpellLogTab === 'spells'));
    spellsTabBtn.textContent = `📖 ${this.i18n.label('spellLogBtn')} (${this.spellLog.getDiscoveredCount()}/${this.spellLog.getTotalRulesCount()})`;
    spellsTabBtn.addEventListener('click', () => {
      if (this.activeSpellLogTab !== 'spells') {
        this.activeSpellLogTab = 'spells';
        this.renderSpellLog();
      }
    });

    const diaryTabBtn = document.createElement('button');
    diaryTabBtn.type = 'button';
    diaryTabBtn.id = 'tab-layla-diary';
    diaryTabBtn.className = `kol-modal-tab-btn${this.activeSpellLogTab === 'diary' ? ' is-active' : ''}`;
    diaryTabBtn.setAttribute('role', 'tab');
    diaryTabBtn.setAttribute('aria-selected', String(this.activeSpellLogTab === 'diary'));
    const diaryEntries = this.saveDataRef ? DiarySystem.buildDiaryEntries(this.saveDataRef) : [];
    diaryTabBtn.textContent = `✎ ${this.i18n.t({ ar: 'يوميات ليلى', en: 'Layla’s Diary' })} (${diaryEntries.length})`;
    diaryTabBtn.addEventListener('click', () => {
      if (this.activeSpellLogTab !== 'diary') {
        this.activeSpellLogTab = 'diary';
        this.renderSpellLog();
      }
    });

    tabBar.append(spellsTabBtn, diaryTabBtn);

    const body = document.createElement('div');
    body.className = 'kol-modal-body';

    if (this.activeSpellLogTab === 'diary') {
      this.populateDiaryBody(body, diaryEntries);
      card.append(header, tabBar, body);
      backdrop.append(card);
      this.host.append(backdrop);
      return;
    }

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

          const crimsonUnlocked = Boolean(entry.crimsonDiscovered);
          const safeUnlocked = Boolean(
            !entry.modesUsed || entry.modesUsed.includes('safe') || !crimsonUnlocked
          );

          // Hide crimsonTitle (e.g. "False Light") strictly until Crimson Overload is actually cast!
          const titleSpan = document.createElement('span');
          if (crimsonUnlocked && rule.crimsonTitle) {
            titleSpan.textContent = `${this.i18n.t(rule.title)} / ${this.i18n.t(rule.crimsonTitle)}`;
          } else {
            titleSpan.textContent = this.i18n.t(rule.title);
          }

          const badgesWrap = document.createElement('span');
          badgesWrap.className = 'kol-mode-badges';
          if (safeUnlocked) {
            const safeBadge = document.createElement('span');
            safeBadge.className = 'kol-mode-badge';
            safeBadge.textContent = this.i18n.t({ ar: 'آمن', en: 'Safe' });
            badgesWrap.append(safeBadge);
          }
          if (crimsonUnlocked) {
            const crimBadge = document.createElement('span');
            crimBadge.className = 'kol-mode-badge is-crimson';
            crimBadge.textContent = this.i18n.t({ ar: 'قرمزي', en: 'Crimson' });
            badgesWrap.append(crimBadge);
          }

          const countSpan = document.createElement('span');
          countSpan.className = 'kol-tabular';
          countSpan.style.color = '#fbbf24';
          countSpan.textContent = `×${entry.count}`;

          head.append(left, titleSpan, badgesWrap, countSpan);
          row.append(head);

          if (safeUnlocked) {
            const safeNote = document.createElement('p');
            safeNote.className = 'kol-spell-note';
            safeNote.textContent = `«${this.i18n.t(rule.princessNote)}»`;
            row.append(safeNote);
          }
          if (crimsonUnlocked && rule.crimsonNote) {
            const crimNote = document.createElement('p');
            crimNote.className = 'kol-spell-note';
            crimNote.style.color = '#fda4af';
            crimNote.textContent = `«${this.i18n.t(rule.crimsonNote)}»`;
            row.append(crimNote);
          }
        }

        block.append(row);
      }

      body.append(block);
    }

    // Preserve migrated legacy: true entries without inflating the 21-family insight count
    const legacyEntries = this.spellLog.getLegacyEntries();
    if (legacyEntries.length > 0) {
      const legacyBlock = document.createElement('div');
      legacyBlock.className = 'kol-chapter-block';

      const legTitle = document.createElement('div');
      legTitle.className = 'kol-chapter-title';
      legTitle.textContent = this.i18n.t({
        ar: 'أرشيف الختم القديم (إرث v1.0)',
        en: 'Legacy Seal Archive (v1.0)'
      });
      legacyBlock.append(legTitle);

      for (const leg of legacyEntries) {
        const meta = LEGACY_ARCHIVE_META[leg.ruleId];
        const row = document.createElement('div');
        row.className = 'kol-spell-row';

        const head = document.createElement('div');
        head.className = 'kol-spell-head';

        const titleSpan = document.createElement('span');
        titleSpan.textContent = meta ? this.i18n.t(meta.title) : leg.ruleId;

        const legBadge = document.createElement('span');
        legBadge.className = 'kol-mode-badge is-legacy';
        legBadge.textContent = this.i18n.t({ ar: 'إرث', en: 'Legacy' });

        const countSpan = document.createElement('span');
        countSpan.className = 'kol-tabular';
        countSpan.style.color = '#fbbf24';
        countSpan.textContent = `×${leg.count}`;

        head.append(titleSpan, legBadge, countSpan);
        row.append(head);

        if (meta) {
          const note = document.createElement('p');
          note.className = 'kol-spell-note';
          note.textContent = `«${this.i18n.t(meta.note)}»`;
          row.append(note);
        }

        legacyBlock.append(row);
      }

      body.append(legacyBlock);
    }

    card.append(header, tabBar, body);
    backdrop.append(card);
    this.host.append(backdrop);
  }

  private populateDiaryBody(
    body: HTMLDivElement,
    entries: ReturnType<typeof DiarySystem.buildDiaryEntries>
  ): void {
    const intro = document.createElement('p');
    intro.className = 'kol-spell-note';
    intro.textContent = this.i18n.t({
      ar: 'تدوّنُ ليلى ما رأته، وما تظنّه، وما تشعرُ به — وحين تتكشّف قرائن جديدةٌ يبقى هامشُها القديمُ مرئيّاً بجانب إدراكها الجديد.',
      en: 'Layla records what she saw, what she thinks, and what she feels — whenever new clues emerge, her earlier margin note remains visible beside the revision.'
    });
    body.append(intro);

    if (entries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'kol-spell-note';
      empty.textContent = this.i18n.t({
        ar: 'لم تكتب ليلى صفحتها الأولى بعد.',
        en: 'Layla has not written her first page yet.'
      });
      body.append(empty);
      return;
    }

    for (const entry of entries) {
      const card = document.createElement('article');
      card.className = 'kol-diary-entry';
      card.dataset.diaryId = entry.id;

      const head = document.createElement('div');
      head.className = 'kol-diary-entry-head';

      const titleEl = document.createElement('strong');
      titleEl.textContent = this.i18n.t(entry.title);

      const chBadge = document.createElement('span');
      chBadge.className = 'kol-mode-badge';
      chBadge.textContent = this.i18n.t({
        ar: `الفصل ${entry.chapter}`,
        en: `Ch ${entry.chapter}`
      });

      head.append(titleEl, chBadge);
      card.append(head);

      // Layer 1: What she saw
      const sawRow = document.createElement('div');
      sawRow.className = 'kol-diary-layer';
      const sawLabel = document.createElement('span');
      sawLabel.className = 'kol-diary-layer-label';
      sawLabel.textContent = this.i18n.t({ ar: 'ما رأته:', en: 'What she saw:' });
      const sawText = document.createElement('p');
      sawText.className = 'kol-diary-layer-text';
      sawText.textContent = this.i18n.t(entry.saw);
      sawRow.append(sawLabel, sawText);
      card.append(sawRow);

      // Layer 2: What she thinks (+ visible struck-through original margin when revised!)
      const thinksRow = document.createElement('div');
      thinksRow.className = 'kol-diary-layer';
      const thinksLabel = document.createElement('span');
      thinksLabel.className = 'kol-diary-layer-label';
      thinksLabel.textContent = this.i18n.t({ ar: 'ما تظنّه:', en: 'What she thinks:' });
      thinksRow.append(thinksLabel);

      if (entry.hasRevision) {
        const oldWrap = document.createElement('p');
        oldWrap.className = 'kol-diary-layer-text';
        const oldTag = document.createElement('span');
        oldTag.className = 'kol-diary-old-tag';
        oldTag.textContent = this.i18n.t({ ar: 'هامش قديم: ', en: 'Earlier note: ' });
        const delEl = document.createElement('del');
        delEl.className = 'kol-diary-struck';
        delEl.textContent = this.i18n.t(entry.originalThinks);
        oldWrap.append(oldTag, delEl);
        thinksRow.append(oldWrap);

        for (const rev of entry.revisions) {
          const revBox = document.createElement('div');
          revBox.className = 'kol-diary-revision';
          revBox.dataset.revisionId = rev.id;

          const dateEl = document.createElement('span');
          dateEl.className = 'kol-diary-date';
          dateEl.textContent = `↳ ${this.i18n.t(rev.datedLabel)}`;

          const revText = document.createElement('p');
          revText.className = 'kol-diary-layer-text';
          revText.textContent = this.i18n.t(rev.revisedThinks);

          revBox.append(dateEl, revText);
          thinksRow.append(revBox);
        }
      } else {
        const thinksText = document.createElement('p');
        thinksText.className = 'kol-diary-layer-text';
        thinksText.textContent = this.i18n.t(entry.currentThinks);
        thinksRow.append(thinksText);
      }
      card.append(thinksRow);

      // Layer 3: What she feels
      const feelsRow = document.createElement('div');
      feelsRow.className = 'kol-diary-layer';
      const feelsLabel = document.createElement('span');
      feelsLabel.className = 'kol-diary-layer-label';
      feelsLabel.textContent = this.i18n.t({ ar: 'ما تشعر به:', en: 'What she feels:' });
      const feelsText = document.createElement('p');
      feelsText.className = 'kol-diary-layer-text is-feels';
      feelsText.textContent = `«${this.i18n.t(entry.feels)}»`;
      feelsRow.append(feelsLabel, feelsText);
      card.append(feelsRow);

      body.append(card);
    }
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
          ? 'الختم القرمزي (Crimson Overload): مفعل ✓'
          : 'تفعيل الختم القرمزي (Crimson Overload)',
        en: saveData.bloodDebugEnabled
          ? 'Crimson Seal (Crimson Overload): ON ✓'
          : 'Enable Crimson Seal (Crimson Overload)'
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

    if (formula.length === 2) {
      const a = isElementV2(formula[0]) ? formula[0] : migrateLegacyElement(formula[0]).element;
      const b = isElementV2(formula[1]) ? formula[1] : migrateLegacyElement(formula[1]).element;
      return [makeIcon(a, a), makeSpan('+'), makeIcon(b, b)];
    }
    return [makeSpan(formula.join(' + '))];
  }
}
