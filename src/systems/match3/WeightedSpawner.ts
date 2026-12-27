import { RETENTION_CONFIG } from '../../config/balance';
import {
  getEffectiveCorruptedSpawnWeight,
  getEffectiveLevelElements,
  getLevelElementSchedule,
  normalizeAllowedElements,
  normalizeElementId
} from '../../magic/ElementSystem';
import type { ElementType, LegacyElementType } from '../../types/gameTypes';

export const CRIMSON_DEBUG_SPAWN_RATIO = 0.16;
export const BLOOD_DEBUG_SPAWN_RATIO = CRIMSON_DEBUG_SPAWN_RATIO;
export const DEFAULT_FIVE_SIX_GOAL_WEIGHT_BONUS = 0.16;
export const SPECIAL_DROUGHT_PULSE_THRESHOLD = 5;

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WeightedSpawnerOptions {
  seed?: number;
  levelId?: string;
  allowedElements?: Array<ElementType | LegacyElementType>;
  consecutiveFails?: number;
  goalElements?: Array<ElementType | LegacyElementType>;
  bloodDebugEnabled?: boolean;
  corruptedDebugEnabled?: boolean;
  corruptedSpawnWeight?: number;
  bloodSpawnRatio?: number;
  goalElementWeightBonus?: number;
}

export interface SpawnPickOptions {
  exclude?: ReadonlySet<ElementType> | ElementType[];
  neighborElement?: ElementType | null;
  dominantElement?: ElementType | null;
  allowCorrupted?: boolean;
}

export interface SpawnedPieceSpec {
  element: ElementType;
  corrupted: boolean;
}

export class WeightedSpawner {
  private readonly prng: () => number;
  private readonly levelId: string | null;
  private allowedElements: ElementType[];
  private consecutiveFails: number;
  private goalElements: Set<ElementType>;
  private corruptedDebugEnabled: boolean;
  private readonly baseCorruptedSpawnWeight: number;
  private readonly goalElementWeightBonus: number;
  private movesWithoutSpecialMatch = 0;

  constructor(options: WeightedSpawnerOptions = {}) {
    this.prng = createMulberry32(options.seed ?? 0x4b4f4c33);
    this.levelId = options.levelId ?? null;
    const schedule = this.levelId ? getLevelElementSchedule(this.levelId) : null;

    if (options.allowedElements && options.allowedElements.length > 0 && !schedule) {
      this.allowedElements = normalizeAllowedElements(options.allowedElements);
    } else if (this.levelId) {
      this.allowedElements = getEffectiveLevelElements(this.levelId, options.allowedElements);
    } else {
      this.allowedElements = ['FIRE', 'WATER', 'EARTH', 'LIGHT'];
    }

    this.consecutiveFails = Math.max(0, options.consecutiveFails ?? 0);
    this.goalElements = new Set(
      (options.goalElements ?? []).map((el) => normalizeElementId(el))
    );
    this.corruptedDebugEnabled = Boolean(
      options.corruptedDebugEnabled ?? options.bloodDebugEnabled
    );

    const rawCorruptedWeight =
      options.corruptedSpawnWeight ??
      (this.levelId
        ? getEffectiveCorruptedSpawnWeight(this.levelId, options.bloodSpawnRatio)
        : (options.bloodSpawnRatio ?? 0));
    this.baseCorruptedSpawnWeight = Math.max(0, Math.min(0.45, rawCorruptedWeight));

    const defaultBonus =
      this.allowedElements.length >= 5 ? DEFAULT_FIVE_SIX_GOAL_WEIGHT_BONUS : 0;
    this.goalElementWeightBonus = Math.max(
      0,
      options.goalElementWeightBonus ?? schedule?.goalElementWeightBonus ?? defaultBonus
    );
  }

  public recordMoveSpecialOutcome(createdSpecialOr4Plus: boolean): void {
    if (createdSpecialOr4Plus) {
      this.movesWithoutSpecialMatch = 0;
    } else {
      this.movesWithoutSpecialMatch += 1;
    }
  }

  public getMovesWithoutSpecialMatch(): number {
    return this.movesWithoutSpecialMatch;
  }

  public isTacticalPulseActive(): boolean {
    return this.movesWithoutSpecialMatch >= SPECIAL_DROUGHT_PULSE_THRESHOLD;
  }

  public getGoalElementWeightBonus(): number {
    return this.goalElementWeightBonus;
  }

  public nextFloat(): number {
    return this.prng();
  }

  public nextInt(maxExclusive: number): number {
    if (maxExclusive <= 1) return 0;
    return Math.floor(this.prng() * maxExclusive);
  }

  public setConsecutiveFails(fails: number): void {
    this.consecutiveFails = Math.max(0, Math.floor(fails));
  }

  public setBloodDebugEnabled(enabled: boolean): void {
    this.corruptedDebugEnabled = enabled;
  }

  public setCorruptedDebugEnabled(enabled: boolean): void {
    this.corruptedDebugEnabled = enabled;
  }

  public getEffectiveCorruptedSpawnWeight(): number {
    if (this.corruptedDebugEnabled) {
      return Math.max(this.baseCorruptedSpawnWeight, CRIMSON_DEBUG_SPAWN_RATIO);
    }
    return this.baseCorruptedSpawnWeight;
  }

  public isCorruptedEnabled(): boolean {
    return this.getEffectiveCorruptedSpawnWeight() > 0;
  }

  public isBloodEnabled(): boolean {
    return this.isCorruptedEnabled();
  }

  public getEffectiveElements(): ElementType[] {
    return [...this.allowedElements];
  }

  public getMercyFactor(): number {
    let factor = 0;
    for (const tier of RETENTION_CONFIG.softMercyThresholds) {
      if (this.consecutiveFails >= tier.minFails) {
        factor = tier.mercyFactor;
      }
    }
    return factor;
  }

  public rollCorrupted(allowCorrupted = true): boolean {
    if (!allowCorrupted) return false;
    const rate = this.getEffectiveCorruptedSpawnWeight();
    if (rate <= 0) return false;
    return this.prng() < rate;
  }

  public spawnElement(options: SpawnPickOptions = {}): ElementType {
    const excludeSet = options.exclude
      ? options.exclude instanceof Set
        ? options.exclude
        : new Set(options.exclude)
      : null;

    const pool = this.getEffectiveElements().filter((el) => !excludeSet || !excludeSet.has(el));
    const activePool = pool.length > 0 ? pool : this.getEffectiveElements();

    const mercy = this.getMercyFactor();
    const pulseActive = this.isTacticalPulseActive();
    const weights = new Map<ElementType, number>();
    let totalWeight = 0;

    for (const el of activePool) {
      let w = 1.0;
      if (this.goalElements.has(el)) {
        w *= 1 + mercy + this.goalElementWeightBonus;
      }
      if (options.neighborElement && options.neighborElement === el) {
        if (mercy > 0) {
          w += mercy * 0.5;
        }
        if (pulseActive) {
          // Gentle deterministic Mulberry32 tactical clustering boost after 5 non-special moves
          w += 0.35;
        }
      }
      if (pulseActive && options.dominantElement && options.dominantElement === el) {
        w += 0.25;
      }
      weights.set(el, w);
      totalWeight += w;
    }

    let roll = this.prng() * totalWeight;
    for (const el of activePool) {
      roll -= weights.get(el) ?? 1.0;
      if (roll <= 0) {
        return el;
      }
    }

    return activePool[activePool.length - 1];
  }

  public spawnPieceSpec(options: SpawnPickOptions = {}): SpawnedPieceSpec {
    const element = this.spawnElement(options);
    const corrupted = this.rollCorrupted(options.allowCorrupted ?? true);
    return { element, corrupted };
  }
}
