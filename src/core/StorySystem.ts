import { createDefaultNarrative, NARRATIVE_DEFAULTS } from '../config/balance';
import type {
  EndingId,
  NarrativeState,
  PortraitCrackLevel,
  PortraitKey,
  StoryChoiceOption
} from '../types/gameTypes';

export interface ChoiceApplyResult {
  applied: boolean;
  changedFromPrevious: boolean;
  optionId: string;
  motherEcho: MotherEchoResult;
  isPermanentDeath: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface MotherEchoResult {
  triggered: boolean;
  restoreSoul: number;
  restoreHp: number;
  shouldPurifyBloodTiles: boolean;
}

export interface CollapseNarrativeResult {
  deaths: number;
  soul: number;
  sanity: number;
  motherEcho: MotherEchoResult;
  isPermanentDeath: boolean;
}

export interface PortraitContext {
  curseTriggered?: boolean;
  endingId?: EndingId | null;
  fatigue?: number;
  hp?: number;
}

export class StorySystem {
  private readonly state: NarrativeState;

  constructor(initialState?: NarrativeState) {
    this.state = initialState ?? createDefaultNarrative();
  }

  public getState(): NarrativeState {
    return this.state;
  }

  public applyNarrativeDelta(
    delta: Partial<
      Pick<
        NarrativeState,
        'soul' | 'sanity' | 'knowledge' | 'forbiddenMerges' | 'mercyChoices' | 'leaveChoices'
      >
    >
  ): { motherEcho: MotherEchoResult; isPermanentDeath: boolean } {
    if (typeof delta.soul === 'number') {
      this.state.soul = clamp(this.state.soul + delta.soul, 0, 100);
    }
    if (typeof delta.sanity === 'number') {
      this.state.sanity = clamp(this.state.sanity + delta.sanity, 0, 100);
    }
    if (typeof delta.knowledge === 'number') {
      this.state.knowledge = clamp(this.state.knowledge + delta.knowledge, 0, 100);
    }
    if (typeof delta.forbiddenMerges === 'number') {
      this.state.forbiddenMerges = Math.max(0, this.state.forbiddenMerges + delta.forbiddenMerges);
    }
    if (typeof delta.mercyChoices === 'number') {
      this.state.mercyChoices = Math.max(0, this.state.mercyChoices + delta.mercyChoices);
    }
    if (typeof delta.leaveChoices === 'number') {
      this.state.leaveChoices = Math.max(0, this.state.leaveChoices + delta.leaveChoices);
    }

    const motherEcho = this.tryTriggerMotherEcho();
    return {
      motherEcho,
      isPermanentDeath: this.isPermanentDeath()
    };
  }

  public recordCollapseOrLoss(): CollapseNarrativeResult {
    this.state.deaths += 1;
    this.state.soul = clamp(this.state.soul + NARRATIVE_DEFAULTS.deathPenalty.soul, 0, 100);
    this.state.sanity = clamp(this.state.sanity + NARRATIVE_DEFAULTS.deathPenalty.sanity, 0, 100);

    const motherEcho = this.tryTriggerMotherEcho();
    return {
      deaths: this.state.deaths,
      soul: this.state.soul,
      sanity: this.state.sanity,
      motherEcho,
      isPermanentDeath: this.isPermanentDeath()
    };
  }

  public tryTriggerMotherEcho(): MotherEchoResult {
    if (this.state.soul <= 0 && !this.state.motherEchoUsed) {
      this.state.soul = NARRATIVE_DEFAULTS.motherEchoRestoreSoul;
      this.state.motherEchoUsed = true;
      return {
        triggered: true,
        restoreSoul: NARRATIVE_DEFAULTS.motherEchoRestoreSoul,
        restoreHp: NARRATIVE_DEFAULTS.motherEchoRestoreHp,
        shouldPurifyBloodTiles: true
      };
    }

    return {
      triggered: false,
      restoreSoul: 0,
      restoreHp: 0,
      shouldPurifyBloodTiles: false
    };
  }

  public isPermanentDeath(): boolean {
    return this.state.soul <= 0 || this.state.deaths >= 12;
  }

  public evaluateEnding(overrideState?: NarrativeState): EndingId {
    const s = overrideState ?? this.state;

    // Priority 1: Silent Ruin (Permanent death after Mother's Echo or 12 collapses)
    if (s.soul <= 0 || s.deaths >= 12) {
      return 'ending_death_silent';
    }

    // Priority 2: Cage of Rosy Illusions (Broken sanity or insufficient truth)
    if (s.sanity <= 15 || s.knowledge < 60) {
      return 'ending_rosy_delusion';
    }

    // Priority 3: Crown of Redress (High knowledge, intact sanity, justice/mercy path)
    if (s.knowledge >= 75 && s.sanity >= 40 && s.mercyChoices >= s.leaveChoices) {
      return 'ending_sovereign_redress';
    }

    // Priority 4: Default Fallback (Free Departure — zero unmapped states)
    return 'ending_free_departure';
  }

  public getPortraitKey(context: PortraitContext = {}): PortraitKey {
    const { curseTriggered = false, endingId = null, fatigue = 0, hp = 100 } = context;

    if (endingId === 'ending_death_silent' || this.isPermanentDeath()) {
      return 'empty';
    }
    if (endingId === 'ending_rosy_delusion' || this.state.sanity <= 15) {
      return 'hollow_smile';
    }
    if (endingId === 'ending_sovereign_redress') {
      return 'sovereign';
    }
    if (endingId === 'ending_free_departure') {
      return 'free_traveler';
    }

    if (this.state.soul <= 25 || hp <= 25) {
      return 'fading_ghost';
    }
    if (curseTriggered && (this.state.soul <= 65 || this.state.sanity <= 65 || fatigue >= 50)) {
      return 'weary_cracked';
    }
    if (curseTriggered) {
      return 'cursed_shock';
    }
    if (fatigue >= 50) {
      return 'weary_cracked';
    }
    return 'naive_happy';
  }

  public awardLevelKnowledgeOnce(
    levelId: string,
    amount: number,
    rewardedLevelIds: string[]
  ): number {
    if (amount <= 0 || rewardedLevelIds.includes(levelId)) {
      return 0;
    }
    rewardedLevelIds.push(levelId);
    this.applyNarrativeDelta({ knowledge: amount });
    return amount;
  }

  public applyChoiceOption(
    option: StoryChoiceOption,
    choiceLevelId: string,
    chapterChoicesMade: Record<string, string>,
    allOptions?: StoryChoiceOption[]
  ): ChoiceApplyResult {
    const previousId = chapterChoicesMade[choiceLevelId];
    if (previousId === option.id) {
      return {
        applied: false,
        changedFromPrevious: false,
        optionId: option.id,
        motherEcho: {
          triggered: false,
          restoreSoul: 0,
          restoreHp: 0,
          shouldPurifyBloodTiles: false
        },
        isPermanentDeath: this.isPermanentDeath()
      };
    }

    // If re-testing an alternate choice in Dev Lab, cleanly reverse the previous option's deltas first
    if (previousId && allOptions) {
      const prevOption = allOptions.find((o) => o.id === previousId);
      if (prevOption) {
        const reversed: Partial<
          Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>
        > = {};
        if (typeof prevOption.effect.soul === 'number') reversed.soul = -prevOption.effect.soul;
        if (typeof prevOption.effect.sanity === 'number') reversed.sanity = -prevOption.effect.sanity;
        if (typeof prevOption.effect.knowledge === 'number') reversed.knowledge = -prevOption.effect.knowledge;
        if (typeof prevOption.effect.mercyChoices === 'number') {
          reversed.mercyChoices = -prevOption.effect.mercyChoices;
        }
        if (typeof prevOption.effect.leaveChoices === 'number') {
          reversed.leaveChoices = -prevOption.effect.leaveChoices;
        }
        this.applyNarrativeDelta(reversed);
      }
    }

    const deltaRes = this.applyNarrativeDelta(option.effect);
    chapterChoicesMade[choiceLevelId] = option.id;

    return {
      applied: true,
      changedFromPrevious: Boolean(previousId),
      optionId: option.id,
      motherEcho: deltaRes.motherEcho,
      isPermanentDeath: deltaRes.isPermanentDeath
    };
  }

  public getPortraitCrackLevel(
    overrideState?: Pick<NarrativeState, 'soul' | 'deaths'>
  ): PortraitCrackLevel {
    const s = overrideState ?? this.state;
    if (s.soul <= 20 || s.deaths >= 9) return 3;
    if (s.soul <= 45 || s.deaths >= 6) return 2;
    if (s.soul <= 70 || s.deaths >= 3) return 1;
    return 0;
  }
}
