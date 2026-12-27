import {
  GRIMOIRE_BY_ID,
  OVERHEAT_CONFIG,
  VITAL_DEFAULTS
} from '../../config/balance';
import {
  createPerLevelMagicCapState,
  lookupInteraction,
  makeCanonicalPairKey,
  resolveInteractionVariant,
  type PerLevelMagicCapState
} from '../../magic/ElementMatrix';
import type {
  AltarSlotState,
  ElementType,
  GrimoireRule,
  LocalizedText,
  SpellBoardEffect,
  SpellCastMode,
  SpellRuleCategory,
  V2InteractionDefinition
} from '../../types/gameTypes';

import {
  CASCADE_BONUS_HIT_STOP_MS,
  CASCADE_BONUS_MANA_RESTORE,
  CASCADE_BONUS_MIN_STEPS
} from './JuiceController';

export interface CascadeBonusResult {
  triggered: boolean;
  chainLength: number;
  manaRestore: number;
  hitStopMs: number;
}

/**
 * Grants +4 Mana strictly ONCE per player move when a single move chains 3+ cascade steps.
 */
export function evaluateCascadeBonus(cascadeStepsCount: number): CascadeBonusResult {
  const cleanCount = Math.max(0, Math.floor(cascadeStepsCount));
  if (cleanCount >= CASCADE_BONUS_MIN_STEPS) {
    return {
      triggered: true,
      chainLength: cleanCount,
      manaRestore: CASCADE_BONUS_MANA_RESTORE,
      hitStopMs: CASCADE_BONUS_HIT_STOP_MS
    };
  }
  return {
    triggered: false,
    chainLength: cleanCount,
    manaRestore: 0,
    hitStopMs: 0
  };
}

export interface PlayerMoveMagicInput {
  primaryElement: ElementType;
  involvesCorrupted?: boolean;
  maxMatchLength: number;
  hasLTShape: boolean;
  cascadeStepsCount?: number;
  directPair?: [ElementType, ElementType] | null;
  directPairCorrupted?: [boolean, boolean] | null;
  currentMana: number;
  forcedOvercast?: boolean;
  baseMoveScore?: number;
  levelId?: string;
  rewardedSpellKnowledgeKeys?: Set<string>;
}

export interface TriggeredSpellEffectSummary {
  category: SpellRuleCategory;
  boardEffect: SpellBoardEffect;
  scoreDelta: number;
  extraMoves: number;
  manaDelta: number;
  hpDelta: number;
  freezeShapesCount: number;
  fatigueSpike: number;
  soulDelta: number;
  sanityDelta: number;
  knowledgeDelta: number;
  forbiddenMergesDelta: number;
}

export interface TriggeredSpellRecord {
  ruleId: string;
  pairKey: string;
  mode: SpellCastMode;
  interaction: V2InteractionDefinition;
  rule: GrimoireRule;
  effect: TriggeredSpellEffectSummary;
  displayTitle: LocalizedText;
  princessNote: LocalizedText;
  fiveMatchSoulBonusApplied: boolean;
  cappedByResourceLimit: boolean;
  knowledgeBlockedByLevelCap: boolean;
}

export interface ScheduledBoardEffect {
  ruleId: string;
  mode: SpellCastMode;
  effect: SpellBoardEffect;
  freezeCount: number;
}

export interface MagicResolutionResult {
  triggeredRules: TriggeredSpellRecord[];
  overheatTriggered: boolean;
  lowManaWeakened: boolean;
  spellPowerMultiplier: number;
  altarSlotsAfter: [AltarSlotState | null, AltarSlotState | null];
  altarPairCast: [ElementType, ElementType] | null;
  crimsonOverloadCast: boolean;
  cascadeBonus: CascadeBonusResult;
  safeMatchManaRegen: number;
  totalScoreDelta: number;
  echoBonusScore: number;
  totalExtraMoves: number;
  totalManaDelta: number;
  totalHpDelta: number;
  totalFatigueSpike: number;
  totalSoulDelta: number;
  totalSanityDelta: number;
  totalKnowledgeDelta: number;
  totalForbiddenMergesDelta: number;
  totalFreezeShapesCount: number;
  boardEffects: ScheduledBoardEffect[];
}

export class MagicSynthesisEngine {
  private altarSlots: [AltarSlotState | null, AltarSlotState | null] = [null, null];
  private consecutiveOverheatCount = 0;
  private capState: PerLevelMagicCapState = createPerLevelMagicCapState();

  public reset(): void {
    this.altarSlots = [null, null];
    this.consecutiveOverheatCount = 0;
    this.capState = createPerLevelMagicCapState();
  }

  public getAltarSlots(): [AltarSlotState | null, AltarSlotState | null] {
    return [
      this.altarSlots[0] ? { ...this.altarSlots[0] } : null,
      this.altarSlots[1] ? { ...this.altarSlots[1] } : null
    ];
  }

  public getConsecutiveFlameCount(): number {
    return this.consecutiveOverheatCount;
  }

  public getPerLevelCapState(): PerLevelMagicCapState {
    return { ...this.capState };
  }

  /**
   * Resolves all 21 neutral interactions (15 distinct pairs + 6 self pairs A+A).
   */
  public lookupPairRuleId(a: ElementType, b: ElementType): string | null {
    return lookupInteraction(a, b)?.id ?? null;
  }

  public processPlayerMove(input: PlayerMoveMagicInput): MagicResolutionResult {
    const triggeredRules: TriggeredSpellRecord[] = [];
    const seenRuleIds = new Set<string>();
    let altarPairCast: [ElementType, ElementType] | null = null;
    let crimsonOverloadCast = false;

    const lowManaWeakened = input.currentMana < VITAL_DEFAULTS.lowManaThreshold;
    const spellPowerMultiplier = lowManaWeakened
      ? VITAL_DEFAULTS.lowManaSpellPowerMultiplier
      : 1.0;

    const fireInteraction = (
      a: ElementType,
      b: ElementType,
      isCrimson: boolean,
      maxMatchLength: number
    ) => {
      const interaction = lookupInteraction(a, b);
      if (!interaction || seenRuleIds.has(interaction.id)) return;
      const rule = GRIMOIRE_BY_ID[interaction.id];
      if (!rule) return;

      seenRuleIds.add(interaction.id);
      if (isCrimson) {
        crimsonOverloadCast = true;
      }

      const resolved = resolveInteractionVariant(interaction, {
        isCrimson,
        maxMatchLength,
        levelId: input.levelId,
        capState: this.capState,
        rewardedSpellKnowledgeKeys: input.rewardedSpellKnowledgeKeys
      });

      triggeredRules.push({
        ruleId: interaction.id,
        pairKey: makeCanonicalPairKey(a, b),
        mode: resolved.mode,
        interaction,
        rule,
        displayTitle: resolved.displayTitle,
        princessNote: resolved.princessNote,
        fiveMatchSoulBonusApplied: resolved.fiveMatchSoulBonusApplied,
        cappedByResourceLimit: resolved.cappedByResourceLimit,
        knowledgeBlockedByLevelCap: resolved.knowledgeBlockedByLevelCap,
        effect: {
          category: resolved.category,
          boardEffect: resolved.boardEffect,
          scoreDelta: resolved.scoreDelta,
          extraMoves: resolved.extraMoves,
          manaDelta: resolved.manaDelta,
          hpDelta: resolved.hpDelta,
          freezeShapesCount: resolved.freezeShapesCount,
          fatigueSpike: resolved.fatigueSpike,
          soulDelta: resolved.soulDelta,
          sanityDelta: resolved.sanityDelta,
          knowledgeDelta: resolved.knowledgeDelta,
          forbiddenMergesDelta: resolved.forbiddenMergesDelta
        }
      });
    };

    const { primaryElement, maxMatchLength, directPair } = input;
    const primaryCorrupted = Boolean(input.involvesCorrupted);
    const forcedOvercast = Boolean(input.forcedOvercast);

    // 1. Direct special+element pair OR 2-Rune Altar charge & synthesis (ALL 21 pairs incl. A+A!)
    if (directPair) {
      const [a, b] = directPair;
      const isCrimson = Boolean(
        input.directPairCorrupted?.[0] ||
          input.directPairCorrupted?.[1] ||
          primaryCorrupted ||
          forcedOvercast
      );
      altarPairCast = [a, b];
      fireInteraction(a, b, isCrimson, maxMatchLength);
      this.altarSlots = [null, null];
    } else if (
      this.altarSlots[0] === null &&
      primaryElement === 'LIGHT' &&
      maxMatchLength >= 5
    ) {
      // Focused 5-match of LIGHT immediately resolves int_light_light (with once/level soul:+2 cap)
      altarPairCast = ['LIGHT', 'LIGHT'];
      fireInteraction('LIGHT', 'LIGHT', primaryCorrupted || forcedOvercast, maxMatchLength);
      this.altarSlots = [null, null];
    } else if (this.altarSlots[0] === null) {
      this.altarSlots[0] = {
        element: primaryElement,
        corrupted: primaryCorrupted
      };
    } else {
      const slotA = this.altarSlots[0];
      const slotB: AltarSlotState = {
        element: primaryElement,
        corrupted: primaryCorrupted
      };
      this.altarSlots[1] = slotB;
      altarPairCast = [slotA.element, slotB.element];

      const isCrimson = Boolean(slotA.corrupted || slotB.corrupted || forcedOvercast);
      fireInteraction(slotA.element, slotB.element, isCrimson, maxMatchLength);

      // Immediately clear both altar slots after synthesis fires
      this.altarSlots = [null, null];
    }

    // 2. Overheat check strictly from v2_core.json via OVERHEAT_CONFIG (FIRE x3 -> hp -5, fatigue +6, soul 0)
    let overheatTriggered = false;
    if (primaryElement === OVERHEAT_CONFIG.element) {
      this.consecutiveOverheatCount += 1;
      if (this.consecutiveOverheatCount >= OVERHEAT_CONFIG.consecutiveMovesThreshold) {
        overheatTriggered = true;
        this.consecutiveOverheatCount = 0;
      }
    } else {
      this.consecutiveOverheatCount = 0;
    }

    // 3. Aggregate all effects strictly from resolved recipes + OVERHEAT_CONFIG
    let totalScoreDelta = 0;
    let totalExtraMoves = 0;
    let totalManaDelta = 0;
    let totalHpDelta = 0;
    let totalFatigueSpike = 0;
    let totalSoulDelta = 0;
    let totalSanityDelta = 0;
    let totalKnowledgeDelta = 0;
    let totalForbiddenMergesDelta = 0;
    let totalFreezeShapesCount = 0;
    const boardEffects: ScheduledBoardEffect[] = [];

    for (const rec of triggeredRules) {
      const eff = rec.effect;
      const scaledScore =
        eff.scoreDelta > 0 ? Math.round(eff.scoreDelta * spellPowerMultiplier) : eff.scoreDelta;

      totalScoreDelta += scaledScore;
      totalExtraMoves += eff.extraMoves;
      totalManaDelta += eff.manaDelta;
      totalHpDelta += eff.hpDelta;
      totalFatigueSpike += eff.fatigueSpike;
      totalSoulDelta += eff.soulDelta;
      totalSanityDelta += eff.sanityDelta;
      totalKnowledgeDelta += eff.knowledgeDelta;
      totalForbiddenMergesDelta += eff.forbiddenMergesDelta;
      totalFreezeShapesCount += eff.freezeShapesCount;

      boardEffects.push({
        ruleId: rec.ruleId,
        mode: rec.mode,
        effect: eff.boardEffect,
        freezeCount: eff.freezeShapesCount
      });
    }

    if (overheatTriggered) {
      totalHpDelta += OVERHEAT_CONFIG.hpDelta;
      totalSoulDelta += OVERHEAT_CONFIG.soulDelta; // 0 in v2_core.json!
      totalFatigueSpike += OVERHEAT_CONFIG.fatigueSpike;
    }

    // Slow mana regen (+1) once per calm non-corrupted match of WATER/EARTH/LIGHT
    const safeMatchManaRegen =
      !primaryCorrupted &&
      (primaryElement === 'LIGHT' || primaryElement === 'EARTH' || primaryElement === 'WATER')
        ? 1
        : 0;

    // Cascade 3+ Bonus: +4 Mana strictly ONCE per player move (zero loops)
    const cascadeBonus = evaluateCascadeBonus(input.cascadeStepsCount ?? 1);

    return {
      triggeredRules,
      overheatTriggered,
      lowManaWeakened,
      spellPowerMultiplier,
      altarSlotsAfter: this.getAltarSlots(),
      altarPairCast,
      crimsonOverloadCast,
      cascadeBonus,
      safeMatchManaRegen,
      totalScoreDelta,
      echoBonusScore: 0,
      totalExtraMoves,
      totalManaDelta,
      totalHpDelta,
      totalFatigueSpike,
      totalSoulDelta,
      totalSanityDelta,
      totalKnowledgeDelta,
      totalForbiddenMergesDelta,
      totalFreezeShapesCount,
      boardEffects
    };
  }
}
