import type {
  ElementV2,
  LocalizedText,
  SpellBoardEffect,
  SpellCastMode,
  SpellRuleCategory,
  V2InteractionDefinition
} from '../types/gameTypes';
import { V2_CORE_DATA } from './ElementSystem';

export interface PerLevelMagicCapState {
  waterEarthReliefCount: number;
  waterWaterExtraMoveCount: number;
  waterAirExtraMoveCount: number;
  lightLightFiveMatchSoulCount: number;
}

export function createPerLevelMagicCapState(): PerLevelMagicCapState {
  return {
    waterEarthReliefCount: 0,
    waterWaterExtraMoveCount: 0,
    waterAirExtraMoveCount: 0,
    lightLightFiveMatchSoulCount: 0
  };
}

export interface ResolvedInteractionOutput {
  interaction: V2InteractionDefinition;
  mode: SpellCastMode;
  category: SpellRuleCategory;
  boardEffect: SpellBoardEffect;
  scoreDelta: number;
  manaDelta: number;
  hpDelta: number;
  fatigueSpike: number;
  soulDelta: number;
  sanityDelta: number;
  knowledgeDelta: number;
  extraMoves: number;
  freezeShapesCount: number;
  forbiddenMergesDelta: number;
  fiveMatchSoulBonusApplied: boolean;
  cappedByResourceLimit: boolean;
  knowledgeBlockedByLevelCap: boolean;
  displayTitle: LocalizedText;
  princessNote: LocalizedText;
}

export interface ResolveInteractionOptions {
  isCrimson: boolean;
  maxMatchLength?: number;
  levelId?: string;
  capState?: PerLevelMagicCapState;
  rewardedSpellKnowledgeKeys?: Set<string>;
}

export function makeCanonicalPairKey(a: ElementV2, b: ElementV2): string {
  return a <= b ? `${a}+${b}` : `${b}+${a}`;
}

export const V2_INTERACTIONS: readonly V2InteractionDefinition[] = V2_CORE_DATA.interactions;

const INTERACTION_BY_ID = new Map<string, V2InteractionDefinition>();
const INTERACTION_BY_PAIR = new Map<string, V2InteractionDefinition>();

for (const interaction of V2_INTERACTIONS) {
  INTERACTION_BY_ID.set(interaction.id, interaction);
  const key = makeCanonicalPairKey(interaction.elements[0], interaction.elements[1]);
  INTERACTION_BY_PAIR.set(key, interaction);
}

export function getAllInteractions(): readonly V2InteractionDefinition[] {
  return V2_INTERACTIONS;
}

export function getInteractionById(id: string): V2InteractionDefinition | null {
  return INTERACTION_BY_ID.get(id) ?? null;
}

export function lookupInteraction(a: ElementV2, b: ElementV2): V2InteractionDefinition | null {
  return INTERACTION_BY_PAIR.get(makeCanonicalPairKey(a, b)) ?? null;
}

export function getSoulAffectingInteractions(): readonly V2InteractionDefinition[] {
  return V2_INTERACTIONS.filter((item) => item.soulAffecting);
}

function deriveCategory(effect: SpellBoardEffect, isCrimson: boolean): SpellRuleCategory {
  if (isCrimson) {
    return 'crimson_overload';
  }
  switch (effect) {
    case 'melt_ice_or_cancel':
      return 'cancel';
    case 'purify_corrupted_tile':
      return 'purify';
    case 'freeze_two_protect_memory':
    case 'contain_corrupted_tile_to_ice':
    case 'extra_move_on_ice_and_mana':
      return 'freeze';
    case 'deep_isolation_calm_memory':
    case 'silent_eclipse_reveal_trace':
    case 'conceal_hazard_one_turn':
      return 'safe';
    default:
      return 'amplify';
  }
}

function deriveFreezeCount(effect: SpellBoardEffect): number {
  switch (effect) {
    case 'freeze_two_protect_memory':
    case 'contain_corrupted_tile_to_ice':
      return 2;
    case 'abyss_freeze_row':
      return 3;
    default:
      return 0;
  }
}

export function resolveInteractionVariant(
  interaction: V2InteractionDefinition,
  options: ResolveInteractionOptions
): ResolvedInteractionOutput {
  const mode: SpellCastMode = options.isCrimson ? 'crimson' : 'safe';
  // Strict rule: Crimson reads ONLY `interaction.crimson` — NEVER stacks a global defaultPenalty!
  const variant = options.isCrimson ? interaction.crimson : interaction.safe;
  const maxMatchLength = options.maxMatchLength ?? 3;
  const capState = options.capState;

  let manaDelta = variant.mana;
  let hpDelta = variant.hp;
  let fatigueSpike = variant.fatigue;
  let soulDelta = variant.soul;
  let sanityDelta = variant.sanity;
  let knowledgeDelta = variant.knowledge ?? 0;
  let extraMoves = 0;
  let fiveMatchSoulBonusApplied = false;
  let cappedByResourceLimit = false;
  let knowledgeBlockedByLevelCap = false;

  // Enforce soulAffecting invariant: non-soulAffecting recipes NEVER reduce soul
  if (!interaction.soulAffecting && soulDelta < 0) {
    soulDelta = 0;
  }

  // 1. Cap int_water_earth (safe): max 2 relief casts per level to prevent infinite HP/fatigue/mana loop
  if (
    !options.isCrimson &&
    interaction.id === 'int_water_earth' &&
    typeof variant.perLevelEffectCap === 'number'
  ) {
    const used = capState ? capState.waterEarthReliefCount : 0;
    if (used >= variant.perLevelEffectCap) {
      cappedByResourceLimit = true;
      manaDelta = 0;
      hpDelta = 0;
      fatigueSpike = 0;
      sanityDelta = 0;
    } else if (capState) {
      capState.waterEarthReliefCount += 1;
    }
  }

  // 2. Cap int_water_water (safe): extra move at most once per level
  if (
    !options.isCrimson &&
    interaction.id === 'int_water_water' &&
    typeof variant.extraMoveCapPerLevel === 'number'
  ) {
    const used = capState ? capState.waterWaterExtraMoveCount : 0;
    if (used < variant.extraMoveCapPerLevel) {
      extraMoves = 1;
      if (capState) capState.waterWaterExtraMoveCount += 1;
    } else {
      cappedByResourceLimit = true;
      extraMoves = 0;
    }
  }

  // 3. Cap int_water_air (safe): free soft-shuffle move at most once per level
  if (
    !options.isCrimson &&
    interaction.id === 'int_water_air' &&
    typeof variant.extraMoveCapPerLevel === 'number'
  ) {
    const used = capState ? capState.waterAirExtraMoveCount : 0;
    if (used < variant.extraMoveCapPerLevel) {
      extraMoves = 1;
      if (capState) capState.waterAirExtraMoveCount += 1;
    } else {
      cappedByResourceLimit = true;
      extraMoves = 0;
    }
  }

  // 4. Cap int_light_light (safe): soul:+2 ONLY on 5-match and at most once per level
  if (
    !options.isCrimson &&
    interaction.id === 'int_light_light' &&
    interaction.requireMatchSizeForSoulBonus &&
    interaction.fiveMatchBonus
  ) {
    const used = capState ? capState.lightLightFiveMatchSoulCount : 0;
    if (
      maxMatchLength >= interaction.requireMatchSizeForSoulBonus &&
      used < interaction.fiveMatchBonus.perLevelCap
    ) {
      soulDelta += interaction.fiveMatchBonus.soul;
      fiveMatchSoulBonusApplied = true;
      if (capState) capState.lightLightFiveMatchSoulCount += 1;
    } else if (maxMatchLength >= interaction.requireMatchSizeForSoulBonus) {
      cappedByResourceLimit = true;
    }
  }

  // 5. Prevent knowledge farming: spell knowledge awarded ONCE per ruleId per level
  if (
    V2_CORE_DATA.meta.knowledgeFromSpellsOncePerLevel &&
    knowledgeDelta > 0 &&
    options.rewardedSpellKnowledgeKeys
  ) {
    const scopeLevel = options.levelId ?? 'global';
    const knowledgeKey = `${scopeLevel}::${interaction.id}`;
    if (options.rewardedSpellKnowledgeKeys.has(knowledgeKey)) {
      knowledgeDelta = 0;
      knowledgeBlockedByLevelCap = true;
    } else {
      options.rewardedSpellKnowledgeKeys.add(knowledgeKey);
    }
  }

  const displayTitle =
    options.isCrimson && interaction.crimsonTitle ? interaction.crimsonTitle : interaction.title;
  const princessNote = options.isCrimson
    ? interaction.princessNote.crimson
    : interaction.princessNote.safe;

  return {
    interaction,
    mode,
    category: deriveCategory(variant.effect, options.isCrimson),
    boardEffect: variant.effect,
    scoreDelta: variant.score,
    manaDelta,
    hpDelta,
    fatigueSpike,
    soulDelta,
    sanityDelta,
    knowledgeDelta,
    extraMoves,
    freezeShapesCount: deriveFreezeCount(variant.effect),
    forbiddenMergesDelta: options.isCrimson ? 1 : 0,
    fiveMatchSoulBonusApplied,
    cappedByResourceLimit,
    knowledgeBlockedByLevelCap,
    displayTitle,
    princessNote
  };
}
