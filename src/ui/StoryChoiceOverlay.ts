import { STORY_DIALOGUES, WORLDS } from '../config/balance';
import type { I18nSystem } from '../core/I18nSystem';
import type {
  LevelConfig,
  LocalizedText,
  PortraitCrackLevel,
  PortraitKey,
  StoryChoiceOption
} from '../types/gameTypes';

const BRIDGE_MG1_NOTICE: LocalizedText = {
  ar: 'تمهيد: تراجع شرر الشرخ مؤقتاً (حدث النجاة الفيزيائي w1_mg1 سيُضاف في المرحلة 5)... وفجأة يظهر أخوكِ الثالث أمام البوابة!',
  en: 'Prelude: The fissure sparks subside for now (the w1_mg1 survival event arrives in Milestone 5)... suddenly your third brother rushes to the gate!'
};

const CHAPTER1_COMPLETE_TITLE: LocalizedText = {
  ar: 'ختام الفصل الأول: الحديقة الوردية',
  en: 'Chapter 1 Complete: The Rose Garden'
};

const CHAPTER1_EPILOGUE_BODY: LocalizedText = {
  ar: 'سقط الطلاء الوردي إلى الأبد، وانفتح السرداب أسفل الحديقة. الفصل الثاني («أروقة الصمت») وحدث النجاة بالرسم الروني (w1_mg1) قادمان في المرحلتين 5 و6.',
  en: 'The rosy veil has fallen forever, revealing the crypt beneath the garden. Chapter 2 ("Halls of Silence") and the runic survival event (w1_mg1) arrive in Milestones 5 & 6.'
};

export interface ChapterCompletePayload {
  portraitKey: PortraitKey;
  crackLevel: PortraitCrackLevel;
  discoveredSpells: number;
  totalSpells: number;
  chosenOptionLabel: LocalizedText;
}

export interface StoryChoiceCallbacks {
  onSelectOption: (option: StoryChoiceOption) => void;
  onReturnTitle: () => void;
  onReplayChapter1: () => void;
}

export class StoryChoiceOverlay {
  private readonly host: HTMLElement;
  private readonly i18n: I18nSystem;
  private readonly portraitIcons: Record<PortraitKey, string>;
  private readonly crackIcons: Record<1 | 2 | 3, string>;

  private backdropEl: HTMLDivElement | null = null;
  private mode: 'none' | 'choice' | 'chapter_complete' = 'none';
  private activeChoiceLevel: LevelConfig | null = null;
  private activePreviousOptionId: string | null = null;
  private activeCallbacks: StoryChoiceCallbacks | null = null;
  private activeCompletePayload: ChapterCompletePayload | null = null;
  private focusedIndex = 0;

  constructor(
    host: HTMLElement,
    i18n: I18nSystem,
    portraitIcons: Record<PortraitKey, string>,
    crackIcons: Record<1 | 2 | 3, string>
  ) {
    this.host = host;
    this.i18n = i18n;
    this.portraitIcons = portraitIcons;
    this.crackIcons = crackIcons;
  }

  public isOpen(): boolean {
    return this.mode !== 'none';
  }

  public getMode(): 'none' | 'choice' | 'chapter_complete' {
    return this.mode;
  }

  public openW1Choice(
    previousOptionId: string | null,
    callbacks: StoryChoiceCallbacks
  ): void {
    const choiceLevel = WORLDS[0].levels.find((l) => l.id === 'w1_choice');
    if (!choiceLevel || !choiceLevel.choices || choiceLevel.choices.length === 0) {
      return;
    }

    this.close();
    this.mode = 'choice';
    this.activeChoiceLevel = choiceLevel;
    this.activePreviousOptionId = previousOptionId;
    this.activeCallbacks = callbacks;
    this.focusedIndex = 0;

    this.renderChoice();
    window.addEventListener('keydown', this.onKeyDown);
  }

  public showChapterComplete(
    payload: ChapterCompletePayload,
    callbacks: StoryChoiceCallbacks
  ): void {
    this.close();
    this.mode = 'chapter_complete';
    this.activeCompletePayload = payload;
    this.activeCallbacks = callbacks;

    this.renderChapterComplete();
  }

  public refreshLocalization(): void {
    if (this.mode === 'choice') {
      this.renderChoice();
    } else if (this.mode === 'chapter_complete') {
      this.renderChapterComplete();
    }
  }

  public close(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.backdropEl?.remove();
    this.backdropEl = null;
    this.mode = 'none';
  }

  private renderChoice(): void {
    this.backdropEl?.remove();
    const level = this.activeChoiceLevel;
    const cb = this.activeCallbacks;
    if (!level || !level.choices || !cb) return;

    const dialogueKey = level.storyTriggerBefore ?? 'w1_brother3_panic';
    const dialogue = STORY_DIALOGUES[dialogueKey] ?? STORY_DIALOGUES.w1_brother3_panic;

    const backdrop = document.createElement('div');
    backdrop.id = 'story-choice-overlay';
    backdrop.className = 'kol-choice-backdrop';
    this.backdropEl = backdrop;

    const card = document.createElement('div');
    card.className = 'kol-choice-card';

    const bridge = document.createElement('p');
    bridge.className = 'kol-choice-bridge';
    bridge.textContent = this.i18n.t(BRIDGE_MG1_NOTICE);

    const header = document.createElement('div');
    header.className = 'kol-story-speaker';
    header.textContent = this.i18n.t(dialogue.speaker);

    const quote = document.createElement('p');
    quote.className = 'kol-choice-quote';
    quote.textContent = dialogue.lines.map((l) => this.i18n.t(l)).join(' ');

    const optionsList = document.createElement('div');
    optionsList.className = 'kol-settings-group';

    level.choices.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-choice-${opt.id}`;
      btn.className = `kol-choice-option-btn${idx === this.focusedIndex ? ' is-focused' : ''}`;

      const badge = document.createElement('span');
      badge.className = 'kol-choice-key kol-tabular';
      badge.textContent = String(idx + 1);

      const labelSpan = document.createElement('span');
      const prevMarker = this.activePreviousOptionId === opt.id ? ' ✓' : '';
      labelSpan.textContent = `${this.i18n.t(opt.label)}${prevMarker}`;

      btn.append(badge, labelSpan);
      btn.addEventListener('click', () => {
        cb.onSelectOption(opt);
      });
      optionsList.append(btn);
    });

    card.append(bridge, header, quote, optionsList);
    backdrop.append(card);
    this.host.append(backdrop);
  }

  private renderChapterComplete(): void {
    this.backdropEl?.remove();
    const payload = this.activeCompletePayload;
    const cb = this.activeCallbacks;
    if (!payload || !cb) return;

    const backdrop = document.createElement('div');
    backdrop.id = 'chapter-complete-overlay';
    backdrop.className = 'kol-modal-backdrop';
    this.backdropEl = backdrop;

    const card = document.createElement('div');
    card.className = 'kol-modal-card';

    const head = document.createElement('div');
    head.className = 'kol-chapter-epilogue-head';

    const portraitBox = document.createElement('div');
    portraitBox.className = 'kol-portrait-box';
    const img = document.createElement('img');
    img.className = 'kol-portrait-img';
    img.src = this.portraitIcons[payload.portraitKey];
    img.alt = payload.portraitKey;
    portraitBox.append(img);

    if (payload.crackLevel !== 0) {
      const crackImg = document.createElement('img');
      crackImg.className = 'kol-portrait-crack';
      crackImg.src = this.crackIcons[payload.crackLevel];
      crackImg.alt = `crack-${payload.crackLevel}`;
      portraitBox.append(crackImg);
    }

    const titleWrap = document.createElement('div');
    const title = document.createElement('h2');
    title.className = 'kol-modal-title';
    title.textContent = this.i18n.t(CHAPTER1_COMPLETE_TITLE);

    const stats = document.createElement('div');
    stats.className = 'kol-spell-note kol-tabular';
    stats.style.marginTop = '4px';
    stats.style.color = '#fbbf24';
    stats.textContent = `${this.i18n.label('spellLogBtn')}: ${payload.discoveredSpells}/${payload.totalSpells}`;

    titleWrap.append(title, stats);
    head.append(portraitBox, titleWrap);

    const chosenNote = document.createElement('p');
    chosenNote.className = 'kol-choice-bridge';
    chosenNote.textContent = `${this.i18n.t({ ar: 'قراركِ:', en: 'Your decision:' })} «${this.i18n.t(payload.chosenOptionLabel)}»`;

    const epilogue = document.createElement('p');
    epilogue.className = 'kol-choice-quote';
    epilogue.textContent = this.i18n.t(CHAPTER1_EPILOGUE_BODY);

    const actions = document.createElement('div');
    actions.className = 'kol-settings-group';

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.id = 'btn-ch1-return-title';
    titleBtn.className = 'kol-action-btn is-active';
    titleBtn.style.minHeight = '48px';
    titleBtn.textContent = this.i18n.t({ ar: 'العودة للشاشة الرئيسية', en: 'Return to Title Screen' });
    titleBtn.addEventListener('click', () => {
      this.close();
      cb.onReturnTitle();
    });

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.id = 'btn-ch1-replay';
    replayBtn.className = 'kol-action-btn';
    replayBtn.style.minHeight = '48px';
    replayBtn.textContent = this.i18n.t({ ar: 'إعادة الفصل الأول', en: 'Replay Chapter 1' });
    replayBtn.addEventListener('click', () => {
      this.close();
      cb.onReplayChapter1();
    });

    actions.append(titleBtn, replayBtn);
    card.append(head, chosenNote, epilogue, actions);
    backdrop.append(card);
    this.host.append(backdrop);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.mode !== 'choice' || !this.activeChoiceLevel?.choices || !this.activeCallbacks) return;
    const choices = this.activeChoiceLevel.choices;

    if (event.key === '1' && choices[0]) {
      event.preventDefault();
      this.activeCallbacks.onSelectOption(choices[0]);
      return;
    }
    if (event.key === '2' && choices[1]) {
      event.preventDefault();
      this.activeCallbacks.onSelectOption(choices[1]);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
      event.preventDefault();
      this.focusedIndex = (this.focusedIndex - 1 + choices.length) % choices.length;
      this.renderChoice();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
      event.preventDefault();
      this.focusedIndex = (this.focusedIndex + 1) % choices.length;
      this.renderChoice();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const chosen = choices[this.focusedIndex];
      if (chosen) {
        this.activeCallbacks.onSelectOption(chosen);
      }
    }
  };
}
