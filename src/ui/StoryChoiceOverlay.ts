import { getWorldConfig, STORY_DIALOGUES } from '../config/balance';
import type { I18nSystem } from '../core/I18nSystem';
import {
  evaluateCondition,
  type ConditionEvalContext
} from '../core/world/ConditionEvaluator';
import {
  resolveDecisionAlias,
  resolveLevelIdFromDecisionId
} from '../core/world/DecisionLedger';
import type {
  LevelConfig,
  LocalizedText,
  PortraitCrackLevel,
  PortraitKey,
  StoryChoiceOption
} from '../types/gameTypes';

const BRIDGE_NOTICE_BY_WORLD: Record<number, LocalizedText> = {
  1: {
    ar: 'بعد أن هدأ شررُ الشرخ وراء طباشير الختم ووقفتْ مَيس إلى جواركِ، ينتظركِ أخوكِ الأمير كِنان بعيداً عن أعين الحرس.',
    en: 'As the fissure sparks quiet behind your chalk arc with Mays beside you, your brother Prince Kinan waits beyond the guards’ sight.'
  },
  2: {
    ar: 'بعد أن شققتِ طريق النور وسط رماد الأرشيف، تتكشف أمامكِ دفاتر المملكة السرية.',
    en: 'Having cleared a path of light through the burned archive, the kingdom’s secret ledgers lie open before you.'
  },
  3: {
    ar: 'في قاعة الخرائط بين سولاريس المضيئة وأسترال المعتمة، يُعرض أمامكِ مرسومُ الطوارئ المؤقت بكلّ تبعاته.',
    en: 'In the Map Hall between lit Solaris and darkened Astral, the temporary emergency decree stands before you with every consequence laid bare.'
  },
  4: {
    ar: 'هدأت شظية اللعنة داخل المرآة الكبرى، وصار مصير المملكة كلها بين يديكِ.',
    en: 'The curse shard has fallen still inside the great mirror, and the fate of the realm rests in your hands.'
  }
};

export const CHAPTER1_EPILOGUE_BY_CHOICE_ID: Readonly<Record<string, LocalizedText>> = {
  w1_demand_truth: {
    ar: 'تخطو ليلى نحو الرواق البارد بعينَين مفتوحتَين؛ وفي الظلّ البعيد يتسلّمُ حارسٌ ورقةً مختومةً ويختفي بين الأعمدة.',
    en: 'Layla steps toward the cold corridor with open eyes; in the far shadow, a guard receives a sealed paper slip and vanishes between the pillars.'
  },
  w1_hide_eyes: {
    ar: 'لم أسألهم اليوم... لكنني لم أنسَ ما رأيت.',
    en: 'I did not ask them today... yet I have not forgotten what I saw.'
  }
};

export const CHAPTER3_EPILOGUE_BY_CHOICE_ID: Readonly<Record<string, LocalizedText>> = {
  accept_as_is: {
    ar: 'بقي المرسومُ نافذاً فوق أسترال دون مراجعة؛ هدأت مصابيحُ سولاريس لكنّ الاحتقان بدأ يتصاعد خلف الأسوار.',
    en: 'The decree stayed in force over Astral without oversight; Solaris’s lamps held steady while unrest deepened beyond the walls.'
  },
  reject_immediately: {
    ar: 'توقّف السحبُ عن أسترال فوراً؛ لكنّ أحياءً في سولاريس أظلمت هذه الليلة، وثقل السؤال على كتفَي ليلى.',
    en: 'The drain on Astral halted at once; yet wards in Solaris darkened tonight, and the cost weighed heavily on Layla’s shoulders.'
  },
  accept_with_safeguards: {
    ar: 'سُجّل المرسومُ بمدةٍ محدّدةٍ وموعدِ مراجعةٍ علنيّةٍ بلا تجديدٍ تلقائي — وبقي الاختبار الحقيقي معلقاً حتى تحين ساعة المراجعة.',
    en: 'The decree was recorded with a fixed term, public review date, and no auto-renewal — its true test awaits the hour of review.'
  },
  prepare_alternative_first: {
    ar: 'بدأ بناءُ العقدة المحليّة في أسترال بتقنينٍ مشتركٍ معلن؛ ليالٍ شحيحةٌ تنتظر المدينتَين قبل أن تضيء العيادة بذاتها.',
    en: 'Work began on Astral’s local node under shared, open rationing; lean nights await both cities before the clinic lights on its own.'
  }
};

const CHAPTER_EPILOGUE_BY_WORLD: Record<number, LocalizedText> = {
  1: {
    ar: 'تخطو ليلى نحو الرواق البارد بعينَين مفتوحتَين؛ ولم يعدِ البلاطُ صامتاً كما كان.',
    en: 'Layla steps toward the cold corridor with open eyes; the flagstones no longer feel silent as before.'
  },
  2: {
    ar: 'تركتِ رماد الأرشيف خلفكِ وصعدتِ نحو ساحة الأسوار حيث ينتظر وليّ العهد الأمير باسل.',
    en: 'You leave the burning archive behind and ascend toward the Ramparts where Crown Prince Basil awaits.'
  },
  3: {
    ar: 'انطوت خرائط أسترال وسولاريس، وانفتحت أمامكِ أبواب غرفة المرايا والقرار الأخير.',
    en: 'The maps of Astral and Solaris folded away, opening the doors to the Chamber of Mirrors and the final reckoning.'
  }
};

const DEFAULT_LOCKED_REASON: LocalizedText = {
  ar: 'مغلق — يتطلب توثيق سجل الطاقة أولاً (إتمام المرحلة w3_l2).',
  en: 'Locked — requires verifying the energy ledger first (complete stage w3_l2).'
};

export interface EvaluatedStoryChoiceOption {
  option: StoryChoiceOption;
  disabled: boolean;
  lockedReason?: LocalizedText;
}

export interface StoryChoiceKeyEventLike {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

export type StoryChoiceKeyResolution =
  | { action: 'ignore' }
  | { action: 'focus'; index: number }
  | { action: 'select'; index: number; option: StoryChoiceOption }
  | { action: 'locked_feedback'; index: number; option: StoryChoiceOption; reason: LocalizedText };

/**
 * Pure helper evaluating `availability` on each choice via fail-closed `ConditionEvaluator`.
 */
export function evaluateStoryChoiceOptions(
  options: readonly StoryChoiceOption[],
  evalContext?: ConditionEvalContext
): EvaluatedStoryChoiceOption[] {
  return options.map((option) => {
    if (!option.availability) {
      return { option, disabled: false };
    }
    const unlocked = evalContext ? evaluateCondition(option.availability, evalContext) : false;
    return {
      option,
      disabled: !unlocked,
      lockedReason: !unlocked ? (option.lockedReason ?? DEFAULT_LOCKED_REASON) : undefined
    };
  });
}

/**
 * Pure keyboard navigation & shortcut resolver (`1..N`, arrows, `Enter`/`Space`):
 * - Strictly ignores shortcuts when `Ctrl`, `Alt`, or `Meta` is pressed.
 * - NEVER executes any option with `disabled === true` on `1..N` or `Enter`/`Space` —
 *   returns `locked_feedback` instead so the UI pulses `lockedReason`.
 */
export function resolveStoryChoiceKeyEvent(
  event: StoryChoiceKeyEventLike,
  options: readonly EvaluatedStoryChoiceOption[],
  focusedIndex: number
): StoryChoiceKeyResolution {
  if (options.length === 0) return { action: 'ignore' };
  if (event.ctrlKey || event.altKey || event.metaKey) {
    return { action: 'ignore' };
  }

  if (event.key >= '1' && event.key <= '9') {
    const idx = Number(event.key) - 1;
    if (idx >= 0 && idx < options.length) {
      const target = options[idx];
      if (target.disabled) {
        return {
          action: 'locked_feedback',
          index: idx,
          option: target.option,
          reason: target.lockedReason ?? DEFAULT_LOCKED_REASON
        };
      }
      return { action: 'select', index: idx, option: target.option };
    }
    return { action: 'ignore' };
  }

  if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
    return {
      action: 'focus',
      index: (focusedIndex - 1 + options.length) % options.length
    };
  }

  if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
    return {
      action: 'focus',
      index: (focusedIndex + 1) % options.length
    };
  }

  if (event.key === 'Enter' || event.key === ' ') {
    const safeIdx = Math.max(0, Math.min(options.length - 1, focusedIndex));
    const target = options[safeIdx];
    if (!target) return { action: 'ignore' };
    if (target.disabled) {
      return {
        action: 'locked_feedback',
        index: safeIdx,
        option: target.option,
        reason: target.lockedReason ?? DEFAULT_LOCKED_REASON
      };
    }
    return { action: 'select', index: safeIdx, option: target.option };
  }

  return { action: 'ignore' };
}

export interface ChapterCompletePayload {
  worldId: number;
  completedWorldName: LocalizedText;
  nextWorldName: LocalizedText | null;
  portraitKey: PortraitKey;
  crackLevel: PortraitCrackLevel;
  discoveredSpells: number;
  totalSpells: number;
  chosenOptionId?: string;
  chosenOptionLabel: LocalizedText;
  extraNote?: LocalizedText;
}

export interface StoryChoiceCallbacks {
  onSelectOption: (option: StoryChoiceOption) => void;
  onNextWorld?: () => void;
  onOpenWorldMap: () => void;
  onReturnTitle: () => void;
  onReplayWorld: () => void;
}

export interface OpenChoiceOptions {
  legacyLocked?: boolean;
  evalContext?: ConditionEvalContext;
  optionsOverride?: StoryChoiceOption[];
  customBridgeNotice?: LocalizedText;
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
  private activeEvaluatedOptions: EvaluatedStoryChoiceOption[] = [];
  private activeDecisionId: string | null = null;
  private activePreviousOptionId: string | null = null;
  private activeLegacyLocked = false;
  private activeCustomBridge: LocalizedText | null = null;
  private activeCallbacks: StoryChoiceCallbacks | null = null;
  private activeCompletePayload: ChapterCompletePayload | null = null;
  private focusedIndex = 0;
  private lockedPulseIndex: number | null = null;
  private lockedFeedbackText: LocalizedText | null = null;
  private lockedPulseTimer: ReturnType<typeof setTimeout> | null = null;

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

  public getActiveDecisionId(): string | null {
    return this.activeDecisionId;
  }

  public openChoice(
    worldId: number,
    choiceLevelOrDecisionId: string,
    previousOptionId: string | null,
    callbacks: StoryChoiceCallbacks,
    options?: OpenChoiceOptions
  ): void {
    const world = getWorldConfig(worldId);
    const resolvedLevelId = resolveLevelIdFromDecisionId(choiceLevelOrDecisionId);
    const canonicalDecisionId = resolveDecisionAlias(resolvedLevelId);
    const choiceLevel = world.levels.find(
      (l) => l.id === resolvedLevelId || resolveDecisionAlias(l.id) === canonicalDecisionId
    );
    const rawOptions = options?.optionsOverride ?? choiceLevel?.choices ?? [];
    if (!choiceLevel || rawOptions.length === 0) {
      return;
    }

    this.close();
    this.mode = 'choice';
    this.activeWorldId = world.worldId;
    this.activeChoiceLevel = choiceLevel;
    this.activeEvaluatedOptions = evaluateStoryChoiceOptions(rawOptions, options?.evalContext);
    this.activeDecisionId = canonicalDecisionId;
    this.activePreviousOptionId = previousOptionId;
    this.activeLegacyLocked = Boolean(options?.legacyLocked);
    this.activeCustomBridge = options?.customBridgeNotice ?? null;
    this.activeCallbacks = callbacks;
    this.focusedIndex = Math.max(
      0,
      this.activeEvaluatedOptions.findIndex((o) => !o.disabled)
    );
    this.lockedPulseIndex = null;
    this.lockedFeedbackText = null;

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
    if (this.lockedPulseTimer !== null) {
      clearTimeout(this.lockedPulseTimer);
      this.lockedPulseTimer = null;
    }
    this.backdropEl?.remove();
    this.backdropEl = null;
    this.activeDecisionId = null;
    this.activeEvaluatedOptions = [];
    this.activeLegacyLocked = false;
    this.activeCustomBridge = null;
    this.lockedPulseIndex = null;
    this.lockedFeedbackText = null;
    this.mode = 'none';
  }

  private triggerLockedFeedback(index: number, reason: LocalizedText): void {
    this.focusedIndex = index;
    this.lockedPulseIndex = index;
    this.lockedFeedbackText = reason;
    this.renderChoice();

    if (this.lockedPulseTimer !== null) {
      clearTimeout(this.lockedPulseTimer);
    }
    this.lockedPulseTimer = setTimeout(() => {
      this.lockedPulseIndex = null;
      if (this.mode === 'choice') {
        this.renderChoice();
      }
    }, 1600);
  }

  private renderChoice(): void {
    this.backdropEl?.remove();
    const level = this.activeChoiceLevel;
    const cb = this.activeCallbacks;
    if (!level || this.activeEvaluatedOptions.length === 0 || !cb) return;

    const dialogueKey = level.storyTriggerBefore ?? 'w1_brother3_panic';
    const dialogue = STORY_DIALOGUES[dialogueKey] ?? STORY_DIALOGUES.w1_brother3_panic;
    const bridgeNotice =
      this.activeCustomBridge ?? BRIDGE_NOTICE_BY_WORLD[this.activeWorldId] ?? BRIDGE_NOTICE_BY_WORLD[1];

    const backdrop = document.createElement('div');
    backdrop.id = 'story-choice-overlay';
    backdrop.dataset.choiceLevel = level.id;
    backdrop.dataset.decisionId = this.activeDecisionId ?? resolveDecisionAlias(level.id);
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
    // Show last summary line when dialogue is long (e.g., 6-line Map Hall already viewed)
    const displayLines =
      dialogue.lines.length > 3 ? [dialogue.lines[dialogue.lines.length - 1]] : dialogue.lines;
    quote.textContent = displayLines.map((l) => this.i18n.t(l)).join(' ');

    card.append(bridge);

    if (this.activeLegacyLocked) {
      const legacyWarn = document.createElement('p');
      legacyWarn.className = 'kol-choice-bridge';
      legacyWarn.style.color = '#fbbf24';
      legacyWarn.textContent = this.i18n.t({
        ar: 'تنبيه: هذا قرارٌ قديمٌ مُرحَّل من الإصدار السابق؛ لا يمكن عكسه من المختبر.',
        en: 'Note: Migrated legacy decision record — reversal is disabled in Dev Lab.'
      });
      card.append(legacyWarn);
    }

    card.append(header, quote);

    const lockedFeedback = document.createElement('div');
    lockedFeedback.id = 'choice-locked-feedback';
    lockedFeedback.className = 'kol-choice-locked-feedback';
    lockedFeedback.setAttribute('role', 'alert');
    if (this.lockedFeedbackText) {
      lockedFeedback.textContent = `🔒 ${this.i18n.t(this.lockedFeedbackText)}`;
    } else {
      lockedFeedback.hidden = true;
    }
    card.append(lockedFeedback);

    const optionsList = document.createElement('div');
    optionsList.className = 'kol-settings-group';

    this.activeEvaluatedOptions.forEach((entry, idx) => {
      const { option: opt, disabled, lockedReason } = entry;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-choice-${opt.id}`;
      btn.dataset.choiceOptionId = opt.id;
      btn.dataset.disabled = String(disabled);
      btn.setAttribute('aria-disabled', String(disabled));

      const classes = ['kol-choice-option-btn'];
      if (idx === this.focusedIndex) classes.push('is-focused');
      if (disabled) classes.push('is-disabled');
      if (idx === this.lockedPulseIndex) classes.push('is-locked-pulse');
      btn.className = classes.join(' ');

      const badge = document.createElement('span');
      badge.className = 'kol-choice-key kol-tabular';
      badge.textContent = disabled ? '🔒' : String(idx + 1);

      const contentWrap = document.createElement('span');
      contentWrap.className = 'kol-choice-option-content';

      const labelSpan = document.createElement('span');
      const prevMarker = this.activePreviousOptionId === opt.id ? ' ✓' : '';
      labelSpan.textContent = `${this.i18n.t(opt.label)}${prevMarker}`;
      contentWrap.append(labelSpan);

      if (disabled && lockedReason) {
        const reasonEl = document.createElement('span');
        reasonEl.className = 'kol-choice-locked-reason';
        reasonEl.textContent = this.i18n.t(lockedReason);
        contentWrap.append(reasonEl);
      } else if (!disabled && opt.tradeoffHint) {
        const hintEl = document.createElement('span');
        hintEl.className = 'kol-choice-tradeoff-hint';
        hintEl.textContent = this.i18n.t(opt.tradeoffHint);
        contentWrap.append(hintEl);
      }

      btn.append(badge, contentWrap);
      btn.addEventListener('click', () => {
        if (disabled) {
          this.triggerLockedFeedback(idx, lockedReason ?? DEFAULT_LOCKED_REASON);
          return;
        }
        cb.onSelectOption(opt);
      });
      optionsList.append(btn);
    });

    card.append(optionsList);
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

    const epilogueText =
      (payload.worldId === 1 && payload.chosenOptionId
        ? CHAPTER1_EPILOGUE_BY_CHOICE_ID[payload.chosenOptionId]
        : payload.worldId === 3 && payload.chosenOptionId
          ? CHAPTER3_EPILOGUE_BY_CHOICE_ID[payload.chosenOptionId]
          : undefined) ??
      CHAPTER_EPILOGUE_BY_WORLD[payload.worldId] ??
      CHAPTER_EPILOGUE_BY_WORLD[1];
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
    card.append(head, chosenNote);
    if (payload.extraNote) {
      const extraEl = document.createElement('p');
      extraEl.className = 'kol-choice-bridge';
      extraEl.style.color = '#fda4af';
      extraEl.textContent = this.i18n.t(payload.extraNote);
      card.append(extraEl);
    }
    card.append(epilogue, actions);
    backdrop.append(card);
    this.host.append(backdrop);
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.mode !== 'choice' || !this.activeCallbacks) return;

    const res = resolveStoryChoiceKeyEvent(
      event,
      this.activeEvaluatedOptions,
      this.focusedIndex
    );

    if (res.action === 'ignore') return;
    event.preventDefault();

    if (res.action === 'focus') {
      this.focusedIndex = res.index;
      this.renderChoice();
      return;
    }

    if (res.action === 'locked_feedback') {
      this.triggerLockedFeedback(res.index, res.reason);
      return;
    }

    if (res.action === 'select') {
      this.activeCallbacks.onSelectOption(res.option);
    }
  };
}
