import rawV2Core from '../../data/v2_core.json';
import type {
  DecisionEffectsApplied,
  DecisionLedgerEntry,
  EvidenceRecord
} from '../../types/gameTypes';

const RAW_ALIASES: Record<string, string> =
  (rawV2Core as { meta?: { levelIdAliases?: Record<string, string> } }).meta?.levelIdAliases ?? {
    w3_choice: 'w3_temporary_decree'
  };

export const LEVEL_ID_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  ...RAW_ALIASES
});

const REVERSE_DECISION_ALIASES: Readonly<Record<string, string>> = Object.freeze(
  Object.entries(RAW_ALIASES).reduce<Record<string, string>>((acc, [levelId, decisionId]) => {
    acc[decisionId] = levelId;
    return acc;
  }, {})
);

const LEGACY_CHAPTER_ORDER: readonly string[] = [
  'w1_choice',
  'w2_choice',
  'w3_choice',
  'w4_choice'
];

const CHAPTER_ID_BY_LEVEL_OR_DECISION: Readonly<Record<string, string>> = {
  w1_choice: 'ch01_rose_garden',
  w2_choice: 'ch02_archive_halls',
  w3_choice: 'ch03_astral_decree',
  w3_temporary_decree: 'ch03_astral_decree',
  w4_choice: 'ch04_chamber_of_mirrors'
};

/**
 * Resolves a campaign levelId (e.g. `w3_choice`) to its canonical V2 decisionId (`w3_temporary_decree`).
 */
export function resolveDecisionAlias(levelOrDecisionId: string): string {
  return LEVEL_ID_ALIASES[levelOrDecisionId] ?? levelOrDecisionId;
}

/**
 * Resolves a canonical V2 decisionId (e.g. `w3_temporary_decree`) back to its campaign levelId (`w3_choice`).
 */
export function resolveLevelIdFromDecisionId(decisionOrLevelId: string): string {
  return REVERSE_DECISION_ALIASES[decisionOrLevelId] ?? decisionOrLevelId;
}

export interface RecordDecisionInput {
  decisionId: string;
  choiceId: string;
  chapterId?: string;
  storyTick: number;
  evidence?: readonly EvidenceRecord[];
  companionsPresent?: readonly string[];
  effectsApplied?: Partial<DecisionEffectsApplied>;
  legacyRecord?: boolean;
}

export interface DevLabReversalCheck {
  allowed: boolean;
  reason?: 'legacy_record_protected';
}

/**
 * Deterministic one-time migration of legacy `chapterChoicesMade` -> `DecisionLedgerEntry[]`.
 * - Deduplicates strictly by canonical `decisionId` (via `resolveDecisionAlias`).
 * - Deterministic sequence ordering (`w1_choice .. w4_choice`, then sorted remaining keys).
 * - Deterministic fields: `storyTick: 0`, `evidenceSnapshot: []`, `companionsPresent: []`, `legacyRecord: true`.
 */
export function migrateLegacyChapterChoices(
  chapterChoicesMade: Readonly<Record<string, string>>,
  existingEntries: readonly DecisionLedgerEntry[] = []
): DecisionLedgerEntry[] {
  const result: DecisionLedgerEntry[] = existingEntries.map((e) => ({
    ...e,
    evidenceSnapshot: e.evidenceSnapshot.map((ev) => ({ ...ev })),
    companionsPresent: [...e.companionsPresent],
    effectsApplied: {
      factsSet: [...e.effectsApplied.factsSet],
      consequencesScheduled: [...e.effectsApplied.consequencesScheduled],
      ...(e.effectsApplied.policyCreated ? { policyCreated: e.effectsApplied.policyCreated } : {}),
      ...(e.effectsApplied.policiesTerminated
        ? { policiesTerminated: [...e.effectsApplied.policiesTerminated] }
        : {}),
      ...(e.effectsApplied.narrativeDelta
        ? { narrativeDelta: { ...e.effectsApplied.narrativeDelta } }
        : {})
    }
  }));

  const seenDecisionIds = new Set<string>(
    result.map((entry) => resolveDecisionAlias(entry.decisionId))
  );
  let nextSequence = result.reduce((maxSeq, entry) => Math.max(maxSeq, entry.sequence), 0);

  const orderedKeys: string[] = [];
  for (const known of LEGACY_CHAPTER_ORDER) {
    if (known in chapterChoicesMade) {
      orderedKeys.push(known);
    }
  }
  const extraKeys = Object.keys(chapterChoicesMade)
    .filter((k) => !LEGACY_CHAPTER_ORDER.includes(k))
    .sort();
  orderedKeys.push(...extraKeys);

  for (const rawKey of orderedKeys) {
    const choiceId = chapterChoicesMade[rawKey];
    if (typeof choiceId !== 'string' || choiceId.trim().length === 0) continue;

    const canonicalDecisionId = resolveDecisionAlias(rawKey);
    if (seenDecisionIds.has(canonicalDecisionId)) {
      continue;
    }

    seenDecisionIds.add(canonicalDecisionId);
    nextSequence += 1;

    result.push({
      decisionId: canonicalDecisionId,
      choiceId,
      sequence: nextSequence,
      chapterId:
        CHAPTER_ID_BY_LEVEL_OR_DECISION[canonicalDecisionId] ??
        CHAPTER_ID_BY_LEVEL_OR_DECISION[rawKey] ??
        'legacy_chapter',
      storyTick: 0,
      evidenceSnapshot: [],
      companionsPresent: [],
      effectsApplied: {
        factsSet: [],
        consequencesScheduled: []
      },
      legacyRecord: true
    });
  }

  return result;
}

/**
 * Append-only, non-erasing permanent Decision Ledger.
 * Prior entries are NEVER deleted or rewritten retroactively.
 */
export class DecisionLedger {
  private readonly entries: DecisionLedgerEntry[];

  constructor(initialEntries: DecisionLedgerEntry[] = []) {
    this.entries = initialEntries;
  }

  public getEntries(): readonly DecisionLedgerEntry[] {
    return this.entries;
  }

  public getLatestEntry(decisionOrLevelId: string): DecisionLedgerEntry | null {
    const canonical = resolveDecisionAlias(decisionOrLevelId);
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      if (resolveDecisionAlias(entry.decisionId) === canonical) {
        return entry;
      }
    }
    return null;
  }

  public hasDecision(decisionOrLevelId: string): boolean {
    return this.getLatestEntry(decisionOrLevelId) !== null;
  }

  public getChoiceId(decisionOrLevelId: string): string | null {
    return this.getLatestEntry(decisionOrLevelId)?.choiceId ?? null;
  }

  public isLegacyRecord(decisionOrLevelId: string): boolean {
    const canonical = resolveDecisionAlias(decisionOrLevelId);
    return this.entries.some(
      (e) => resolveDecisionAlias(e.decisionId) === canonical && e.legacyRecord === true
    );
  }

  /**
   * Reversing a migrated `legacyRecord` in Dev Lab is explicitly disabled so phantom counters
   * (e.g. old v1.0 `w1_choice` mercyChoices) are never mis-inverted.
   */
  public canReverseInDevLab(decisionOrLevelId: string): DevLabReversalCheck {
    if (this.isLegacyRecord(decisionOrLevelId)) {
      return { allowed: false, reason: 'legacy_record_protected' };
    }
    return { allowed: true };
  }

  public recordDecision(input: RecordDecisionInput): DecisionLedgerEntry {
    const canonicalDecisionId = resolveDecisionAlias(input.decisionId);
    const nextSequence =
      this.entries.reduce((maxSeq, entry) => Math.max(maxSeq, entry.sequence), 0) + 1;

    const effectsApplied: DecisionEffectsApplied = {
      factsSet: [...(input.effectsApplied?.factsSet ?? [])],
      consequencesScheduled: [...(input.effectsApplied?.consequencesScheduled ?? [])]
    };
    if (input.effectsApplied?.policyCreated) {
      effectsApplied.policyCreated = input.effectsApplied.policyCreated;
    }
    if (
      input.effectsApplied?.policiesTerminated &&
      input.effectsApplied.policiesTerminated.length > 0
    ) {
      effectsApplied.policiesTerminated = [...input.effectsApplied.policiesTerminated];
    }
    if (input.effectsApplied?.narrativeDelta) {
      effectsApplied.narrativeDelta = { ...input.effectsApplied.narrativeDelta };
    }

    const entry: DecisionLedgerEntry = {
      decisionId: canonicalDecisionId,
      choiceId: input.choiceId,
      sequence: nextSequence,
      chapterId:
        input.chapterId ??
        CHAPTER_ID_BY_LEVEL_OR_DECISION[canonicalDecisionId] ??
        'unknown_chapter',
      storyTick: Math.max(0, Math.floor(input.storyTick)),
      evidenceSnapshot: (input.evidence ?? []).map((ev) => ({
        evidenceId: ev.evidenceId,
        status: ev.status
      })),
      companionsPresent: [...(input.companionsPresent ?? [])],
      effectsApplied,
      ...(input.legacyRecord ? { legacyRecord: true } : {})
    };

    // Append-only: never removes or mutates prior ledger records
    this.entries.push(entry);
    return entry;
  }
}
