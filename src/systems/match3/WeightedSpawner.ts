import { RETENTION_CONFIG } from '../../config/balance';
import type { ElementType } from '../../types/gameTypes';

export const BLOOD_DEBUG_SPAWN_RATIO = 0.16;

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
  allowedElements: ElementType[];
  consecutiveFails?: number;
  goalElements?: ElementType[];
  bloodDebugEnabled?: boolean;
  bloodSpawnRatio?: number;
}

export interface SpawnPickOptions {
  exclude?: ReadonlySet<ElementType> | ElementType[];
  neighborElement?: ElementType | null;
}

export class WeightedSpawner {
  private readonly prng: () => number;
  private allowedElements: ElementType[];
  private consecutiveFails: number;
  private goalElements: Set<ElementType>;
  private bloodDebugEnabled: boolean;
  private readonly bloodSpawnRatio: number;

  constructor(options: WeightedSpawnerOptions) {
    this.prng = createMulberry32(options.seed ?? 0x4b4f4c33);
    this.allowedElements =
      options.allowedElements.length > 0
        ? [...options.allowedElements]
        : ['SUN_CIRCLE', 'LEAF_DIAMOND', 'FROST_HEX', 'FLAME_TRIANGLE'];
    this.consecutiveFails = Math.max(0, options.consecutiveFails ?? 0);
    this.goalElements = new Set(options.goalElements ?? []);
    this.bloodDebugEnabled = Boolean(options.bloodDebugEnabled);
    this.bloodSpawnRatio = Math.max(0.05, Math.min(0.45, options.bloodSpawnRatio ?? BLOOD_DEBUG_SPAWN_RATIO));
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
    this.bloodDebugEnabled = enabled;
  }

  public isBloodEnabled(): boolean {
    return this.bloodDebugEnabled || this.allowedElements.includes('BLOOD_SIGIL');
  }

  public getEffectiveElements(): ElementType[] {
    if (this.bloodDebugEnabled && !this.allowedElements.includes('BLOOD_SIGIL')) {
      return [...this.allowedElements, 'BLOOD_SIGIL'];
    }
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

  public spawnElement(options: SpawnPickOptions = {}): ElementType {
    const excludeSet = options.exclude
      ? options.exclude instanceof Set
        ? options.exclude
        : new Set(options.exclude)
      : null;

    const pool = this.getEffectiveElements().filter((el) => !excludeSet || !excludeSet.has(el));
    const activePool = pool.length > 0 ? pool : this.getEffectiveElements();

    const mercy = this.getMercyFactor();
    const hasBlood = activePool.includes('BLOOD_SIGIL');
    const nonBlood = activePool.filter((el) => el !== 'BLOOD_SIGIL');

    const weights = new Map<ElementType, number>();
    let nonBloodTotal = 0;

    for (const el of nonBlood) {
      let w = 1.0;
      if (this.goalElements.has(el)) {
        w *= 1 + mercy;
      }
      if (options.neighborElement && options.neighborElement === el && mercy > 0) {
        w += mercy * 0.5;
      }
      weights.set(el, w);
      nonBloodTotal += w;
    }

    if (hasBlood) {
      // Exact configured share (~16%) relative to non-blood elements
      const bloodWeight =
        nonBloodTotal > 0
          ? (nonBloodTotal * this.bloodSpawnRatio) / (1 - this.bloodSpawnRatio)
          : 1.0;
      weights.set('BLOOD_SIGIL', bloodWeight);
    }

    let totalWeight = 0;
    for (const w of weights.values()) {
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
}
