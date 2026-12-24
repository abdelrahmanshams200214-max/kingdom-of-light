import {
  GRIMOIRE_BY_ID,
  GRIMOIRE_RULES,
  OVERHEAT_CONFIG,
  SPELL_RULE_EFFECTS,
  VITAL_DEFAULTS
} from '../../config/balance';
import type {
  ElementType,
  GrimoireRule,
  SpellBoardEffect,
  SpellRuleEffect
} from '../../types/gameTypes';

export interface PlayerMoveMagicInput {
  primaryElement: ElementType;
  maxMatchLength: number;
  hasLTShape: boolean;
  directPair?: [ElementType, ElementType] | null;
  currentMana: number;
  baseMoveScore?: number;
}

export interface TriggeredSpellRecord {
  ruleId: string;
  pairKey: string;
  rule: GrimoireRule;
  effect: SpellRuleEffect;
}

export interface ScheduledBoardEffect {
  ruleId: string;
  effect: SpellBoardEffect;
  freezeCount: number;
}

export interface MagicResolutionResult {
  triggeredRules: TriggeredSpellRecord[];
  overheatTriggered: boolean;
  lowManaWeakened: boolean;
  spellPowerMultiplier: number;
  altarSlotsAfter: [ElementType | null, ElementType | null];
  altarPairCast: [ElementType, ElementType] | null;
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

function sortedPairKey(a: ElementType, b: ElementType): string {
  return a < b ? `${a}+${b}` : `${b}+${a}`;
}

export class MagicSynthesisEngine {
  private altarSlots: [ElementType | null, ElementType | null] = [null, null];
  private lastElement: ElementType | null = null;
  private consecutiveFlameCount = 0;

  private readonly pairRuleMap = new Map<string, string>();

  constructor() {
    for (const rule of GRIMOIRE_RULES) {
      if (rule.formula.length === 2) {
        const key = sortedPairKey(
          rule.formula[0] as ElementType,
          rule.formula[1] as ElementType
        );
        this.pairRuleMap.set(key, rule.ruleId);
      }
    }
  }

  public reset(): void {
    this.altarSlots = [null, null];
    this.lastElement = null;
    this.consecutiveFlameCount = 0;
  }

  public getAltarSlots(): [ElementType | null, ElementType | null] {
    return [this.altarSlots[0], this.altarSlots[1]];
  }

  public getConsecutiveFlameCount(): number {
    return this.consecutiveFlameCount;
  }

  public lookupPairRuleId(a: ElementType, b: ElementType): string | null {
    if (a === b) return null;
    return this.pairRuleMap.get(sortedPairKey(a, b)) ?? null;
  }

  public processPlayerMove(input: PlayerMoveMagicInput): MagicResolutionResult {
    const triggeredRules: TriggeredSpellRecord[] = [];
    const seenRuleIds = new Set<string>();
    let altarPairCast: [ElementType, ElementType] | null = null;

    const pushRule = (ruleId: string, pairKey: string) => {
      if (seenRuleIds.has(ruleId)) return;
      const effect = SPELL_RULE_EFFECTS[ruleId];
      const rule = GRIMOIRE_BY_ID[ruleId];
      if (!effect || !rule) return;
      seenRuleIds.add(ruleId);
      triggeredRules.push({ ruleId, pairKey, rule, effect });
    };

    const { primaryElement, maxMatchLength, hasLTShape, directPair } = input;

    // 1. Single-element immediate rules (4 rules)
    if (primaryElement === 'SUN_CIRCLE' && maxMatchLength >= 5) {
      pushRule('rule_pure_circle', 'SUN_CIRCLE_5');
    }
    if (primaryElement === 'FROST_HEX' && (maxMatchLength >= 4 || hasLTShape)) {
      pushRule('rule_frost_time', 'FROST_HEX_4');
    }
    if (primaryElement === 'SHADOW_CRESCENT' && maxMatchLength >= 3) {
      pushRule('rule_shadow_tax', 'SHADOW_CRESCENT_3');
    }
    if (primaryElement === 'BLOOD_SIGIL' && maxMatchLength >= 3) {
      pushRule('rule_blood_basic', 'BLOOD_SIGIL_3');
    }

    // 2. Direct special+element pair OR 2-Rune Altar charge & synthesis (11 pairs)
    if (directPair && directPair[0] !== directPair[1]) {
      const [a, b] = directPair;
      const pairRuleId = this.lookupPairRuleId(a, b);
      if (pairRuleId) {
        altarPairCast = [a, b];
        pushRule(pairRuleId, `${a}+${b}`);
      }
      if (a === 'LEAF_DIAMOND' && b === 'SUN_CIRCLE') {
        pushRule('rule_echo_of_dawn', 'LEAF_DIAMOND->SUN_CIRCLE');
      }
      this.altarSlots = [null, null];
    } else {
      if (this.altarSlots[0] === null) {
        this.altarSlots[0] = primaryElement;
      } else if (this.altarSlots[0] !== primaryElement) {
        const slotA = this.altarSlots[0];
        const slotB = primaryElement;
        this.altarSlots[1] = slotB;
        altarPairCast = [slotA, slotB];

        const pairRuleId = this.lookupPairRuleId(slotA, slotB);
        if (pairRuleId) {
          pushRule(pairRuleId, `${slotA}+${slotB}`);
        }

        // Stacking sequence rule: LEAF -> SUN triggers dawn_harmony + echo_of_dawn
        if (slotA === 'LEAF_DIAMOND' && slotB === 'SUN_CIRCLE') {
          pushRule('rule_echo_of_dawn', 'LEAF_DIAMOND->SUN_CIRCLE');
        }

        // Immediately clear both altar slots after dual synthesis fires
        this.altarSlots = [null, null];
      }
    }

    // 3. Cross-move sequence rule (LEAF matched previous move -> SUN matched this move)
    if (this.lastElement === 'LEAF_DIAMOND' && primaryElement === 'SUN_CIRCLE') {
      pushRule('rule_echo_of_dawn', 'LEAF_DIAMOND->SUN_CIRCLE');
    }

    // 4. Overheat check (OVERHEAT_CONFIG: 3 consecutive FLAME_TRIANGLE moves without cooling)
    let overheatTriggered = false;
    if (primaryElement === OVERHEAT_CONFIG.element) {
      this.consecutiveFlameCount += 1;
      if (this.consecutiveFlameCount >= OVERHEAT_CONFIG.consecutiveMovesThreshold) {
        overheatTriggered = true;
        this.consecutiveFlameCount = 0;
      }
    } else {
      this.consecutiveFlameCount = 0;
    }

    this.lastElement = primaryElement;

    // 5. Aggregate all effects strictly from SPELL_RULE_EFFECTS + OVERHEAT_CONFIG
    const lowManaWeakened = input.currentMana < VITAL_DEFAULTS.lowManaThreshold;
    const spellPowerMultiplier = lowManaWeakened
      ? VITAL_DEFAULTS.lowManaSpellPowerMultiplier
      : 1.0;

    let totalScoreDelta = 0;
    let totalScoreMultiplierBonus = 0;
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
      totalScoreMultiplierBonus += eff.scoreMultiplierBonus;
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
        effect: eff.boardEffect,
        freezeCount: eff.freezeShapesCount
      });
    }

    if (overheatTriggered) {
      totalHpDelta += OVERHEAT_CONFIG.hpDelta;
      totalSoulDelta += OVERHEAT_CONFIG.soulDelta;
      totalFatigueSpike += OVERHEAT_CONFIG.fatigueSpike;
    }

    const baseMoveScore = Math.max(0, input.baseMoveScore ?? 0);
    const echoBonusScore =
      totalScoreMultiplierBonus > 0
        ? Math.round(baseMoveScore * totalScoreMultiplierBonus * spellPowerMultiplier)
        : 0;
    totalScoreDelta += echoBonusScore;

    // Slow mana regen (+1) once per safe gold/emerald move
    const safeMatchManaRegen =
      primaryElement === 'SUN_CIRCLE' || primaryElement === 'LEAF_DIAMOND' ? 1 : 0;

    return {
      triggeredRules,
      overheatTriggered,
      lowManaWeakened,
      spellPowerMultiplier,
      altarSlotsAfter: [this.altarSlots[0], this.altarSlots[1]],
      altarPairCast,
      safeMatchManaRegen,
      totalScoreDelta,
      echoBonusScore,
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
