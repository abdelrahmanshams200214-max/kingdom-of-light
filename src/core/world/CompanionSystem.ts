import rawV2Core from '../../data/v2_core.json';
import type {
  CompanionDefinition,
  LocalizedText,
  SynergyDefinition,
  V2CoreSchemaData,
  WorldState
} from '../../types/gameTypes';
import { evaluateCondition, type ConditionEvalContext } from './ConditionEvaluator';

const V2_DATA = rawV2Core as unknown as V2CoreSchemaData;

/**
 * Hard cap on simultaneously active companions so `#hud-altar-bar` stays within one single row
 * on `360x640` without overflowing or adding a second horizontal bar.
 */
export const MAX_ACTIVE_COMPANIONS = 2;

/**
 * Chapter 3 core synergy pair preserved from V2-D (`salma` + `siraj`).
 */
export const V2D_SLICE_COMPANION_IDS: readonly ['salma', 'siraj'] = ['salma', 'siraj'] as const;

/**
 * Chapter-gated companion unlock schedule (Chapters 2–4 ONLY):
 * - Chapter 1: ZERO companions & ZERO Companion Picker (strict spoiler protection!)
 * - Chapter 2 (Archive House): Iyas (Archivist) & Raed (Former Guard)
 * - Chapter 3 (Astral): Salma, Siraj, Iyas, Raed, Hala
 * - Chapter 4 (Chamber of Mirrors): All 6 companions including Layan (Pathfinder)
 */
export const CHAPTER_COMPANION_UNLOCKS: Readonly<Record<1 | 2 | 3 | 4, readonly string[]>> = {
  1: [],
  2: ['iyas', 'raed'],
  3: ['salma', 'siraj', 'iyas', 'raed', 'hala'],
  4: ['salma', 'siraj', 'iyas', 'raed', 'layan', 'hala']
};

export interface CompanionLoreCard {
  principle: LocalizedText;
  tension: LocalizedText;
}

export const COMPANION_LORE_BY_ID: Readonly<Record<string, CompanionLoreCard>> = {
  salma: {
    principle: {
      ar: 'الإنسانُ ليس رقماً في خطةِ إنقاذ.',
      en: 'A person is never a number in a rescue plan.'
    },
    tension: {
      ar: 'تتردّد أمام القرار المؤلم وتصطدم بحسابات سِراج الباردة.',
      en: 'Hesitates at painful trade-offs and clashes with Siraj’s cold math.'
    }
  },
  siraj: {
    principle: {
      ar: 'لا حكمَ على نظامٍ لا نفهم عمله.',
      en: 'Never judge a system you do not understand.'
    },
    tension: {
      ar: 'يميلُ لرؤية الأزمة كمعادلةٍ فنيّة، ويتعلّم من سلمى وهالة أن للأرقام وجوهاً.',
      en: 'Treats crises as technical equations, learning from Salma & Hala that numbers have faces.'
    }
  },
  iyas: {
    principle: {
      ar: 'الوثيقةُ ليست الحقيقة، لكنّها أثرٌ لا يُمحى.',
      en: 'A record is not the whole truth, yet it is a trace that cannot be erased.'
    },
    tension: {
      ar: 'حفظَ خلسةً ما أمره الأميرُ نَديم بإحراقه؛ بينهما ذنبٌ مشتركٌ وثقةٌ هشّة.',
      en: 'Secretly saved pages Prince Nadim ordered burned; shared guilt binds them.'
    }
  },
  raed: {
    principle: {
      ar: 'القوّةُ وحدها لا تمنحُ شرعيّةً.',
      en: 'Force alone never grants legitimacy.'
    },
    tension: {
      ar: 'تركَ حرسَ الفجر بينما بقيتِ الحارسةُ مَيس لتحمي ليلى — فبينهما توتّرٌ صامت.',
      en: 'Left the Dawn Guard while Warden Mays stayed to protect Layla — tense silence lingers.'
    }
  },
  layan: {
    principle: {
      ar: 'النجاةُ ليست خيانة؛ استخدامُ الضعفاءِ هو الخيانة.',
      en: 'Survival is not betrayal; using the weak is.'
    },
    tension: {
      ar: 'تُخفي المعلوماتِ لحمايةِ مَن تَدلّهم، وتشكّ في نوايا باسل وإياس.',
      en: 'Withholds information even from allies and distrusts Basil and Iyas.'
    }
  },
  hala: {
    principle: {
      ar: 'لا حديثَ باسمِ المتضرّرين بلا مشاركتهم.',
      en: 'Never speak for the burdened without their voice.'
    },
    tension: {
      ar: 'تمثّل صوتَ أسترال في قاعة الخرائط وتواجه تعقيدَ الشبكةِ بصدقٍ مباشر.',
      en: 'Carries Astral’s voice into the Map Hall, challenging Solaris directly.'
    }
  }
};

const ALL_COMPANIONS: readonly CompanionDefinition[] = V2_DATA.companions ?? [];
const ALL_SYNERGIES: readonly SynergyDefinition[] = V2_DATA.synergies ?? [];

const SLICE_ACTIVE_SET: ReadonlySet<string> = new Set<string>(V2D_SLICE_COMPANION_IDS);
const KNOWN_COMPANION_SET: ReadonlySet<string> = new Set<string>(
  ALL_COMPANIONS.map((c) => c.id)
);

export interface RepairingCurrentImpactNode {
  regionId: 'solaris' | 'astral';
  label: LocalizedText;
  impact: LocalizedText;
}

export interface RepairingCurrentPreview {
  synergyId: 'REPAIRING_CURRENT';
  available: boolean;
  noFreeEnergy: true;
  title: LocalizedText;
  affectedNodes: RepairingCurrentImpactNode[];
  summary: LocalizedText;
  missingRequirement?: LocalizedText;
}

export class CompanionSystem {
  public static getAllCompanions(): readonly CompanionDefinition[] {
    return ALL_COMPANIONS;
  }

  public static getSliceActiveCompanions(): CompanionDefinition[] {
    return V2D_SLICE_COMPANION_IDS.map((id) => ALL_COMPANIONS.find((c) => c.id === id)).filter(
      (c): c is CompanionDefinition => Boolean(c)
    );
  }

  public static getCompanionById(id: string): CompanionDefinition | null {
    return ALL_COMPANIONS.find((c) => c.id === id) ?? null;
  }

  public static getSynergyById(id: string): SynergyDefinition | null {
    return ALL_SYNERGIES.find((s) => s.id === id) ?? null;
  }

  public static getLoreById(id: string): CompanionLoreCard | null {
    return COMPANION_LORE_BY_ID[id] ?? null;
  }

  /**
   * Companion Picker is strictly available ONLY in Chapters 2–4.
   * Chapter 1 stays 100% free of Companion Picker to protect Chapter 1 spoilers & pacing.
   */
  public static isCompanionPickerAvailableForWorld(worldId: number): boolean {
    const normalized = Math.floor(worldId);
    return normalized >= 2 && normalized <= 4;
  }

  public static getUnlockedCompanionIdsForWorld(worldId: number): readonly string[] {
    if (worldId <= 1) return CHAPTER_COMPANION_UNLOCKS[1];
    if (worldId === 2) return CHAPTER_COMPANION_UNLOCKS[2];
    if (worldId === 3) return CHAPTER_COMPANION_UNLOCKS[3];
    return CHAPTER_COMPANION_UNLOCKS[4];
  }

  public static getUnlockedCompanionsForWorld(worldId: number): CompanionDefinition[] {
    const unlockedIds = CompanionSystem.getUnlockedCompanionIdsForWorld(worldId);
    return unlockedIds
      .map((id) => ALL_COMPANIONS.find((c) => c.id === id))
      .filter((c): c is CompanionDefinition => Boolean(c));
  }

  /**
   * Sanitizes a companion roster strictly against valid companion IDs, deduplicated,
   * ordered deterministically, and strictly clamped to `MAX_ACTIVE_COMPANIONS = 2`.
   *
   * - When `restrictToSlice = true` (V2-D compatibility), allows ONLY `salma` and `siraj`.
   * - When `allowedIds` is provided, restricts strictly to that chapter's unlocked companions.
   */
  public static sanitizeActiveCompanions(
    raw: unknown,
    restrictToSlice = false,
    allowedIds?: readonly string[]
  ): string[] {
    if (!Array.isArray(raw)) return [];
    const baseAllowed = restrictToSlice ? SLICE_ACTIVE_SET : KNOWN_COMPANION_SET;
    const extraFilter = allowedIds ? new Set(allowedIds) : null;

    const picked: string[] = [];
    for (const item of raw) {
      if (picked.length >= MAX_ACTIVE_COMPANIONS) break;
      if (
        typeof item === 'string' &&
        baseAllowed.has(item) &&
        (!extraFilter || extraFilter.has(item)) &&
        !picked.includes(item)
      ) {
        picked.push(item);
      }
    }

    const pickedSet = new Set(picked);
    const ordered: string[] = [];
    for (const def of ALL_COMPANIONS) {
      if (pickedSet.has(def.id)) ordered.push(def.id);
    }
    return ordered.slice(0, MAX_ACTIVE_COMPANIONS);
  }

  /**
   * Returns active companions allowed in the given chapter (`[]` in Chapter 1, max 2 in Chapters 2–4).
   */
  public static getActiveCompanionsForWorld(
    worldState: Pick<WorldState, 'companionsPresent'>,
    worldId: number
  ): string[] {
    if (!CompanionSystem.isCompanionPickerAvailableForWorld(worldId)) {
      return [];
    }
    const unlocked = CompanionSystem.getUnlockedCompanionIdsForWorld(worldId);
    return CompanionSystem.sanitizeActiveCompanions(worldState.companionsPresent, false, unlocked);
  }

  public static setActiveCompanions(
    worldState: WorldState,
    companionIds: readonly string[],
    restrictToSlice = false,
    worldId?: number
  ): string[] {
    if (typeof worldId === 'number' && !CompanionSystem.isCompanionPickerAvailableForWorld(worldId)) {
      worldState.companionsPresent = [];
      return [];
    }
    const unlocked =
      typeof worldId === 'number' ? CompanionSystem.getUnlockedCompanionIdsForWorld(worldId) : undefined;
    const clean = CompanionSystem.sanitizeActiveCompanions(companionIds, restrictToSlice, unlocked);
    worldState.companionsPresent = clean;
    return clean;
  }

  public static toggleSliceCompanion(
    worldState: WorldState,
    companionId: 'salma' | 'siraj'
  ): string[] {
    const cur = new Set(CompanionSystem.sanitizeActiveCompanions(worldState.companionsPresent, true));
    if (cur.has(companionId)) {
      cur.delete(companionId);
    } else {
      cur.add(companionId);
    }
    return CompanionSystem.setActiveCompanions(worldState, Array.from(cur), true);
  }

  /**
   * Toggles a companion inside Chapters 2–4 while strictly enforcing `MAX_ACTIVE_COMPANIONS = 2`.
   */
  public static toggleCompanionForWorld(
    worldState: WorldState,
    companionId: string,
    worldId: number
  ): { active: string[]; changed: boolean; atCap: boolean } {
    if (!CompanionSystem.isCompanionPickerAvailableForWorld(worldId)) {
      return { active: [], changed: false, atCap: false };
    }
    const unlocked = CompanionSystem.getUnlockedCompanionIdsForWorld(worldId);
    if (!unlocked.includes(companionId)) {
      const cur = CompanionSystem.getActiveCompanionsForWorld(worldState, worldId);
      return { active: cur, changed: false, atCap: false };
    }

    const cur = CompanionSystem.getActiveCompanionsForWorld(worldState, worldId);
    if (cur.includes(companionId)) {
      const next = cur.filter((id) => id !== companionId);
      const saved = CompanionSystem.setActiveCompanions(worldState, next, false, worldId);
      return { active: saved, changed: true, atCap: false };
    }

    if (cur.length >= MAX_ACTIVE_COMPANIONS) {
      return { active: cur, changed: false, atCap: true };
    }

    const saved = CompanionSystem.setActiveCompanions(
      worldState,
      [...cur, companionId],
      false,
      worldId
    );
    return { active: saved, changed: true, atCap: false };
  }

  public static hasBothSliceCompanions(
    worldState: Pick<WorldState, 'companionsPresent'>
  ): boolean {
    const list = worldState.companionsPresent ?? [];
    return list.includes('salma') && list.includes('siraj');
  }

  /**
   * Evaluates `REPAIRING_CURRENT` strictly via fail-closed `ConditionEvaluator`:
   * requires `FACT_PRESENT: energy_ledger_verified` AND `salma` AND `siraj`.
   */
  public static isRepairingCurrentAvailable(ctx: ConditionEvalContext): boolean {
    const synergy = CompanionSystem.getSynergyById('REPAIRING_CURRENT');
    if (!synergy) return false;
    return evaluateCondition(synergy.condition, ctx);
  }

  /**
   * Transparent redistribution preview: explicitly shows which nodes share the load
   * and NEVER creates free energy from nothing (`noFreeEnergy: true`).
   */
  public static getRepairingCurrentPreview(ctx: ConditionEvalContext): RepairingCurrentPreview {
    const synergy = CompanionSystem.getSynergyById('REPAIRING_CURRENT');
    const available = CompanionSystem.isRepairingCurrentAvailable(ctx);
    const hasLedger = ctx.worldState.facts.includes('energy_ledger_verified');
    const hasBoth = CompanionSystem.hasBothSliceCompanions(ctx.worldState);

    let missingRequirement: LocalizedText | undefined;
    if (!available) {
      if (!hasBoth && !hasLedger) {
        missingRequirement = {
          ar: 'يتطلب اصطحاب سلمى وسِراج معاً وتوثيق سجل الطاقة في المرحلة w3_l2.',
          en: 'Requires both Salma & Siraj and verifying the energy ledger in stage w3_l2.'
        };
      } else if (!hasBoth) {
        missingRequirement = {
          ar: 'يتطلب اصطحاب سلمى وسِراج معاً لتفعيل مجرى الإصلاح.',
          en: 'Requires both Salma and Siraj in your party to activate Repairing Current.'
        };
      } else if (!hasLedger) {
        missingRequirement = {
          ar: 'أتمّي المرحلة w3_l2 مع سِراج لتوثيق سجل الطاقة أولاً.',
          en: 'Complete stage w3_l2 with Siraj to verify the energy ledger first.'
        };
      }
    }

    return {
      synergyId: 'REPAIRING_CURRENT',
      available,
      noFreeEnergy: true,
      title: synergy?.title ?? { ar: 'مجرى الإصلاح', en: 'Repairing Current' },
      affectedNodes: [
        {
          regionId: 'astral',
          label: { ar: 'عيادة أسترال (عقدة محليّة)', en: 'Astral Clinic (Local Node)' },
          impact: {
            ar: 'تثبيت الحدّ الأدنى لإمداد العيادة دون إطفاءٍ مفاجئ.',
            en: 'Stabilizes minimum clinic supply without sudden blackouts.'
          }
        },
        {
          regionId: 'solaris',
          label: { ar: 'أحياء سولاريس غير الحرجة', en: 'Non-Critical Solaris Wards' },
          impact: {
            ar: 'تقنينٌ مؤقتٌ معلن — لا طاقةَ من العدم، بل تقاسمٌ شفافٌ للعبء.',
            en: 'Temporary announced rationing — no energy from nothing, only transparent load sharing.'
          }
        }
      ],
      summary: {
        ar: 'يعيدُ «مجرى الإصلاح» توزيع الحمل بين سولاريس وأسترال بشفافية تامة دون خلق طاقة من العدم.',
        en: 'Repairing Current redistributes load transparently between Solaris and Astral without creating energy from nothing.'
      },
      ...(missingRequirement ? { missingRequirement } : {})
    };
  }

  /**
   * Computes effective w3_mg1 moves threshold for preserving the clinic line:
   * - With both Salma & Siraj: base target (`8` moves)
   * - Solo fallback (missing either): stricter target (`max(4, base - 2)` = `6` moves)
   */
  public static getW3SoloFallbackMovesTarget(
    baseTarget: number,
    worldState: Pick<WorldState, 'companionsPresent'>
  ): number {
    const cleanBase = Math.max(4, Math.floor(baseTarget));
    return CompanionSystem.hasBothSliceCompanions(worldState)
      ? cleanBase
      : Math.max(4, cleanBase - 2);
  }
}
