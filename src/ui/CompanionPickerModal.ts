import { ELEMENT_BY_ID } from '../config/balance';
import type { I18nSystem } from '../core/I18nSystem';
import { CompanionSystem, MAX_ACTIVE_COMPANIONS } from '../core/world/CompanionSystem';
import { WorldStateSystem } from '../core/world/WorldStateSystem';
import type { GameSaveData, LocalizedText } from '../types/gameTypes';

export interface CompanionPickerCallbacks {
  onConfirm: (selectedCompanions: string[]) => void;
  onCancel: () => void;
}

const CHAPTER_PICKER_TITLES: Record<number, LocalizedText> = {
  2: {
    ar: 'مرافقو الفصل الثاني — دار السجل',
    en: 'Chapter 2 Companions — Archive House'
  },
  3: {
    ar: 'مرافقو الفصل الثالث — مدينة أسترال',
    en: 'Chapter 3 Companions — City of Astral'
  },
  4: {
    ar: 'مرافقو الفصل الرابع — غرفة المرايا',
    en: 'Chapter 4 Companions — Chamber of Mirrors'
  }
};

/**
 * Chapters 2–4 Companion Picker modal (safe DOM construction only, accessible >= 48px touch targets).
 * Strictly disabled in Chapter 1 to protect Chapter 1 spoilers and pacing.
 * Enforces `MAX_ACTIVE_COMPANIONS = 2` so `#hud-altar-bar` stays within one single row on `360x640`.
 */
export class CompanionPickerModal {
  private readonly host: HTMLElement;
  private readonly i18n: I18nSystem;
  private backdropEl: HTMLDivElement | null = null;
  private activeSaveData: GameSaveData | null = null;
  private activeCallbacks: CompanionPickerCallbacks | null = null;
  private activeWorldId = 3;
  private draftSelection: string[] = [];
  private capNoticeVisible = false;
  private isPreLaunchPrompt = false;

  constructor(host: HTMLElement, i18n: I18nSystem) {
    this.host = host;
    this.i18n = i18n;
  }

  public isOpen(): boolean {
    return this.backdropEl !== null;
  }

  public open(
    saveData: GameSaveData,
    callbacks: CompanionPickerCallbacks,
    options?: { worldId?: number; preLaunchPrompt?: boolean }
  ): void {
    this.close();
    const targetWorldId = Math.floor(options?.worldId ?? saveData.currentWorldId ?? 1);
    if (!CompanionSystem.isCompanionPickerAvailableForWorld(targetWorldId)) {
      return;
    }

    this.activeSaveData = saveData;
    this.activeCallbacks = callbacks;
    this.activeWorldId = targetWorldId;
    this.isPreLaunchPrompt = Boolean(options?.preLaunchPrompt);
    this.capNoticeVisible = false;

    const existing = CompanionSystem.getActiveCompanionsForWorld(
      saveData.worldState,
      targetWorldId
    );

    // On first automatic prompt before entering W3, default-select Salma & Siraj
    // so the player never hits soloFallback accidentally.
    const initialList =
      this.isPreLaunchPrompt &&
      targetWorldId === 3 &&
      existing.length === 0 &&
      !saveData.worldState.facts.includes('w3_companion_picker_seen')
        ? ['salma', 'siraj']
        : existing;

    this.draftSelection = [...initialList].slice(0, MAX_ACTIVE_COMPANIONS);
    this.render();
  }

  public refresh(): void {
    if (this.backdropEl) {
      this.render();
    }
  }

  public close(): void {
    this.backdropEl?.remove();
    this.backdropEl = null;
    this.activeSaveData = null;
    this.activeCallbacks = null;
    this.capNoticeVisible = false;
  }

  private render(): void {
    this.backdropEl?.remove();
    const saveData = this.activeSaveData;
    const cb = this.activeCallbacks;
    if (!saveData || !cb) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'companion-picker-modal';
    backdrop.className = 'kol-modal-backdrop';
    backdrop.dataset.worldId = String(this.activeWorldId);
    this.backdropEl = backdrop;

    const card = document.createElement('div');
    card.className = 'kol-modal-card';

    const header = document.createElement('div');
    header.className = 'kol-modal-header';

    const titleText =
      CHAPTER_PICKER_TITLES[this.activeWorldId] ??
      CHAPTER_PICKER_TITLES[3];

    const title = document.createElement('h2');
    title.className = 'kol-modal-title kol-tabular';
    title.textContent = `${this.i18n.t(titleText)} (${this.draftSelection.length}/${MAX_ACTIVE_COMPANIONS})`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-companion-close';
    closeBtn.className = 'kol-modal-close';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', this.i18n.label('close'));
    closeBtn.addEventListener('click', () => {
      this.close();
      cb.onCancel();
    });

    header.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'kol-modal-body';

    const intro = document.createElement('p');
    intro.className = 'kol-spell-note';
    intro.textContent =
      this.activeWorldId >= 3
        ? this.i18n.t({
            ar: 'اختاري ما يصل إلى مرافقَين (حدّ أقصى 2) ليرافقا ليلى. اصطحاب سلمى وسِراج معاً يتيح توافق «مجرى الإصلاح» في أسترال.',
            en: 'Choose up to 2 active companions to travel with Layla. Bringing Salma & Siraj together unlocks Repairing Current in Astral.'
          })
        : this.i18n.t({
            ar: 'اختاري ما يصل إلى مرافقَين (حدّ أقصى 2) لمرافقة ليلى في دار السجل — إياس (أمين الأرشيف) ورائد (الحارس السابق).',
            en: 'Choose up to 2 active companions to accompany Layla inside the Archive House — Iyas (Archivist) and Raed (Former Guard).'
          });
    body.append(intro);

    if (this.capNoticeVisible) {
      const capNotice = document.createElement('div');
      capNotice.id = 'companion-cap-notice';
      capNotice.className = 'kol-choice-locked-feedback';
      capNotice.textContent = this.i18n.t({
        ar: 'الحدّ الأقصى هو مرافقان نشطان معاً (2/2) — أزيلي أحد المختارَين أولاً لاختيار بديل.',
        en: 'Maximum 2 active companions (2/2) — deselect one first to pick another.'
      });
      body.append(capNotice);
    }

    const companions = CompanionSystem.getUnlockedCompanionsForWorld(this.activeWorldId);
    for (const comp of companions) {
      const selected = this.draftSelection.includes(comp.id);
      const atCap = !selected && this.draftSelection.length >= MAX_ACTIVE_COMPANIONS;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-companion-toggle-${comp.id}`;
      btn.className = `kol-companion-card${selected ? ' is-selected' : ''}${atCap ? ' is-capped' : ''}`;
      btn.setAttribute('aria-pressed', String(selected));

      const topRow = document.createElement('div');
      topRow.className = 'kol-companion-card-head';

      const nameEl = document.createElement('span');
      nameEl.className = 'kol-companion-name';
      nameEl.textContent = `${this.i18n.t(comp.name)} — ${this.i18n.t(comp.role)}`;

      const stateBadge = document.createElement('span');
      stateBadge.className = `kol-mode-badge${selected ? ' is-active-comp' : ''}`;
      stateBadge.textContent = selected
        ? this.i18n.t({ ar: '✓ مرافق', en: '✓ Active' })
        : atCap
          ? this.i18n.t({ ar: 'ممتلئ (2/2)', en: 'Full (2/2)' })
          : this.i18n.t({ ar: 'غير مختار', en: 'Standby' });

      topRow.append(nameEl, stateBadge);

      const affEl = document.createElement('div');
      affEl.className = 'kol-companion-affinities';
      affEl.textContent = comp.affinities
        .map((el) => `${ELEMENT_BY_ID[el].symbol} ${this.i18n.t(ELEMENT_BY_ID[el].name)}`)
        .join('  +  ');

      btn.append(topRow, affEl);

      const lore = CompanionSystem.getLoreById(comp.id);
      if (lore) {
        const loreEl = document.createElement('div');
        loreEl.className = 'kol-companion-lore';
        loreEl.textContent = `«${this.i18n.t(lore.principle)}»`;
        btn.append(loreEl);
      }

      btn.addEventListener('click', () => {
        if (this.draftSelection.includes(comp.id)) {
          this.draftSelection = this.draftSelection.filter((id) => id !== comp.id);
          this.capNoticeVisible = false;
        } else if (this.draftSelection.length >= MAX_ACTIVE_COMPANIONS) {
          this.capNoticeVisible = true;
        } else {
          this.draftSelection = [...this.draftSelection, comp.id];
          this.capNoticeVisible = false;
        }
        this.render();
      });

      body.append(btn);
    }

    // Live transparent preview of REPAIRING_CURRENT in Worlds 3–4 (zero free energy!)
    if (this.activeWorldId >= 3) {
      const draftWorldState = {
        ...saveData.worldState,
        companionsPresent: [...this.draftSelection]
      };
      const preview = CompanionSystem.getRepairingCurrentPreview({
        ...WorldStateSystem.buildEvalContext(saveData),
        worldState: draftWorldState
      });

      const synBox = document.createElement('div');
      synBox.id = 'companion-synergy-preview';
      synBox.className = `kol-synergy-panel${preview.available ? ' is-ready' : ''}`;

      const synTitle = document.createElement('div');
      synTitle.className = 'kol-chapter-title';
      synTitle.textContent = preview.available
        ? `⚡ ${this.i18n.t(preview.title)} (${this.i18n.t({ ar: 'جاهز', en: 'Ready' })})`
        : `⚡ ${this.i18n.t(preview.title)}`;

      const synSummary = document.createElement('p');
      synSummary.className = 'kol-spell-note';
      synSummary.textContent = this.i18n.t(preview.summary);

      synBox.append(synTitle, synSummary);

      for (const node of preview.affectedNodes) {
        const row = document.createElement('p');
        row.className = 'kol-spell-note';
        row.style.color = node.regionId === 'astral' ? '#5eead4' : '#fde68a';
        row.textContent = `• ${this.i18n.t(node.label)}: ${this.i18n.t(node.impact)}`;
        synBox.append(row);
      }

      if (preview.missingRequirement) {
        const req = document.createElement('p');
        req.className = 'kol-choice-bridge';
        req.textContent = this.i18n.t(preview.missingRequirement);
        synBox.append(req);
      }

      body.append(synBox);
    }

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.id = 'btn-companion-confirm';
    confirmBtn.className = 'kol-action-btn is-active';
    confirmBtn.style.minHeight = '48px';
    confirmBtn.textContent = this.isPreLaunchPrompt
      ? this.i18n.t({ ar: 'تأكيد المرافقين والدخول', en: 'Confirm Companions & Enter' })
      : this.i18n.t({ ar: 'حفظ اختيار المرافقين', en: 'Save Companion Selection' });
    confirmBtn.addEventListener('click', () => {
      const unlocked = CompanionSystem.getUnlockedCompanionIdsForWorld(this.activeWorldId);
      const selectedList = CompanionSystem.sanitizeActiveCompanions(
        this.draftSelection,
        false,
        unlocked
      );
      this.close();
      cb.onConfirm(selectedList);
    });

    card.append(header, body, confirmBtn);
    backdrop.append(card);
    this.host.append(backdrop);
  }
}
