import { getWorldConfig, STORY_DIALOGUES } from '../config/balance';
import type { I18nSystem } from '../core/I18nSystem';
import type {
  LevelConfig,
  LocalizedText,
  PortraitCrackLevel,
  PortraitKey,
  StoryChoiceOption
} from '../types/gameTypes';

const BRIDGE_NOTICE_BY_WORLD: Record<number, LocalizedText> = {
  1: {
    ar: 'بعد أن صددتِ شرر الشرخ بطباشير الختم، يندفع أخوكِ الثالث مذعوراً نحو البوابة!',
    en: 'As the fissure sparks retreat behind your runic chalk, your third brother rushes to the gate in panic!'
  },
  2: {
    ar: 'بعد أن شققتِ طريق النور وسط رماد الأرشيف، تتكشف أمامكِ دفاتر المملكة السرية.',
    en: 'Having cleared a path of light through the burned archive, the kingdom’s secret ledgers lie open before you.'
  },
  3: {
    ar: 'بعد أن فككتِ سلاسل الأسوار الرونية، يقف حارسٌ جريح على عتبة السرداب الملكي.',
    en: 'With the rampart chains unbound, a scorched guard trembles beside the royal crypt gate.'
  },
  4: {
    ar: 'هدأت شظية اللعنة داخل المرآة الكبرى، وصار مصير المملكة كلها بين يديكِ.',
    en: 'The curse shard has fallen still inside the great mirror, and the fate of the realm rests in your hands.'
  }
};

const CHAPTER_EPILOGUE_BY_WORLD: Record<number, LocalizedText> = {
  1: {
    ar: 'سقط الطلاء الوردي إلى الأبد، وانفتح السرداب البارد نحو أروقة الصمت.',
    en: 'The rosy paint has crumbled away, revealing the cold descent into the Halls of Silence.'
  },
  2: {
    ar: 'تركتِ رماد الأرشيف خلفكِ وصعدتِ نحو ساحة الأسوار حيث ينتظر وليّ العهد.',
    en: 'You leave the burning archive behind and ascend toward the Ramparts where the Crown Prince awaits.'
  },
  3: {
    ar: 'تجاوزتِ أسوار القلعة وانفتحت أمامكِ أبواب غرفة المرايا والقرار الأخير.',
    en: 'Beyond the fortress walls, the doors to the Chamber of Mirrors open for the final reckoning.'
  }
};

export interface ChapterCompletePayload {
  worldId: number;
  completedWorldName: LocalizedText;
  nextWorldName: LocalizedText | null;
  portraitKey: PortraitKey;
  crackLevel: PortraitCrackLevel;
  discoveredSpells: number;
  totalSpells: number;
  chosenOptionLabel: LocalizedText;
}

export interface StoryChoiceCallbacks {
  onSelectOption: (option: StoryChoiceOption) => void;
  onNextWorld?: () => void;
  onOpenWorldMap: () => void;
  onReturnTitle: () => void;
  onReplayWorld: () => void;
}

export class StoryChoiceOverlay {
  private readonly host: HTMLElement;
  private readonly i18n: I18nSystem;
  private readonly portraitIcons: Record<PortraitKey, string>;
  private readonly crackIcons: Record<1 | 2 | 3, string>;

  private backdropEl: HTMLDivElement | null = null;
  private mode: 'none' | 'choice' | 'chapter_complete' = 'none';
  private activeWorldId = 1;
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

  public openChoice(
    worldId: number,
    choiceLevelId: string,
    previousOptionId: string | null,
    callbacks: StoryChoiceCallbacks
  ): void {
    const world = getWorldConfig(worldId);
    const choiceLevel = world.levels.find((l) => l.id === choiceLevelId);
    if (!choiceLevel || !choiceLevel.choices || choiceLevel.choices.length === 0) {
      return;
    }

    this.close();
    this.mode = 'choice';
    this.activeWorldId = world.worldId;
    this.activeChoiceLevel = choiceLevel;
    this.activePreviousOptionId = previousOptionId;
    this.activeCallbacks = callbacks;
    this.focusedIndex = 0;

    this.renderChoice();
    window.addEventListener('keydown', this.onKeyDown);
  }

  public openW1Choice(
    previousOptionId: string | null,
    callbacks: StoryChoiceCallbacks
  ): void {
    this.openChoice(1, 'w1_choice', previousOptionId, callbacks);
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
    const bridgeNotice = BRIDGE_NOTICE_BY_WORLD[this.activeWorldId] ?? BRIDGE_NOTICE_BY_WORLD[1];

    const backdrop = document.createElement('div');
    backdrop.id = 'story-choice-overlay';
    backdrop.dataset.choiceLevel = level.id;
    backdrop.className = 'kol-choice-backdrop';
    this.backdropEl = backdrop;

    const card = document.createElement('div');
    card.className = 'kol-choice-card';

    const bridge = document.createElement('p');
    bridge.className = 'kol-choice-bridge';
    bridge.textContent = this.i18n.t(bridgeNotice);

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
    title.textContent = this.i18n.t({
      ar: `ختام الفصل ${payload.worldId}: ${payload.completedWorldName.ar}`,
      en: `Chapter ${payload.worldId} Complete: ${payload.completedWorldName.en}`
    });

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

    const epilogueText = CHAPTER_EPILOGUE_BY_WORLD[payload.worldId] ?? CHAPTER_EPILOGUE_BY_WORLD[1];
    const epilogue = document.createElement('p');
    epilogue.className = 'kol-choice-quote';
    epilogue.textContent = this.i18n.t(epilogueText);

    const actions = document.createElement('div');
    actions.className = 'kol-settings-group';

    if (payload.nextWorldName && cb.onNextWorld) {
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.id = 'btn-chapter-next-world';
      nextBtn.className = 'kol-action-btn is-active';
      nextBtn.style.minHeight = '48px';
      nextBtn.textContent = this.i18n.t({
        ar: `الفصل التالي: ${payload.nextWorldName.ar}`,
        en: `Enter Next Chapter: ${payload.nextWorldName.en}`
      });
      nextBtn.addEventListener('click', () => {
        this.close();
        cb.onNextWorld?.();
      });
      actions.append(nextBtn);
    }

    const mapBtn = document.createElement('button');
    mapBtn.type = 'button';
    mapBtn.id = 'btn-chapter-world-map';
    mapBtn.className = 'kol-action-btn';
    mapBtn.style.minHeight = '48px';
    mapBtn.textContent = this.i18n.t({ ar: 'خريطة العوالم', en: 'World Map' });
    mapBtn.addEventListener('click', () => {
      this.close();
      cb.onOpenWorldMap();
    });

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.id = 'btn-ch1-return-title';
    titleBtn.className = 'kol-action-btn';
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
    replayBtn.textContent = this.i18n.t({ ar: 'إعادة هذا الفصل', en: 'Replay This Chapter' });
    replayBtn.addEventListener('click', () => {
      this.close();
      cb.onReplayWorld();
    });

    actions.append(mapBtn, titleBtn, replayBtn);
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
