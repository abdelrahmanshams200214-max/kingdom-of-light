import {
  createDefaultSaveData,
  LEGACY_SAVE_SCHEMA_VERSION,
  LEGACY_SAVE_STORAGE_KEY,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  VITAL_DEFAULTS
} from '../config/balance';
import { getInteractionById, makeCanonicalPairKey } from '../magic/ElementMatrix';
import { LEGACY_SPELL_LOG_MIGRATION } from '../magic/ElementSystem';
import type {
  ConditionNode,
  DecisionEffectsApplied,
  DecisionLedgerEntry,
  EvidenceRecord,
  EvidenceStatus,
  GameSaveData,
  Language,
  LegacyGameSaveDataV2,
  PendingConsequence,
  PolicyStatus,
  SpellCastMode,
  SpellLogEntry,
  SpellOutcome,
  StorageLike,
  TemporaryPolicy,
  WorldState
} from '../types/gameTypes';
import {
  VALID_EVIDENCE_STATUSES,
  VALID_POLICY_STATUSES
} from './world/ConditionEvaluator';
import { CompanionSystem } from './world/CompanionSystem';
import { comparePendingConsequences } from './world/ConsequenceScheduler';
import { migrateLegacyChapterChoices, resolveDecisionAlias } from './world/DecisionLedger';
import { createDefaultWorldState, safeClone } from './world/WorldStateSystem';

/**
 * Integrity Envelope v1:
 * Wraps localStorage save data inside `{ v: 1, payload, sig }` with a deterministic
 * dual-lane 64-bit FNV-1a integrity tag over canonical key-sorted JSON.
 *
 * Security Note: Because all client-side offline games keep verification logic in the client,
 * this envelope deters casual localStorage edits and detects accidental storage corruption—
 * it is NOT intended as a cryptographic defense against a rooted device or reverse-engineering attacker.
 */
export interface SignedSaveEnvelope<T = GameSaveData> {
  v: 1;
  payload: T;
  sig: string;
}

const SAVE_INTEGRITY_APP_SALT = 'kol_save_envelope_v1::seal_of_light_7f3a9c2e';

const LEGACY_VALID_OUTCOMES: ReadonlySet<SpellOutcome> = new Set<SpellOutcome>([
  'amplify',
  'cancel',
  'purify',
  'freeze',
  'drain',
  'crimson',
  'sequence_bonus',
  'neutral'
]);

const VALID_OUTCOMES: ReadonlySet<SpellOutcome> = new Set<SpellOutcome>([
  'amplify',
  'cancel',
  'purify',
  'freeze',
  'drain',
  'crimson',
  'crimson_overload',
  'sequence_bonus',
  'safe',
  'neutral'
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asLanguage(value: unknown, fallback: Language): Language {
  return value === 'ar' || value === 'en' ? value : fallback;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(',')}}`;
}

export function computeSaveIntegritySig(payload: GameSaveData | LegacyGameSaveDataV2): string {
  const input = `${SAVE_INTEGRITY_APP_SALT}|${canonicalStringify(payload)}`;
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;
  const prime1 = 0x100000001b3n;
  const prime2 = 0x100000001b5n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < input.length; i++) {
    const code = BigInt(input.charCodeAt(i));
    h1 = ((h1 ^ code) * prime1) & mask;
    h2 = ((h2 ^ (code + BigInt(i & 0xff))) * prime2) & mask;
  }
  return `${h1.toString(16).padStart(16, '0')}${h2.toString(16).padStart(16, '0')}`;
}

function isSignedSaveEnvelope(raw: unknown): raw is SignedSaveEnvelope<unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return obj.v === 1 && 'payload' in obj && typeof obj.sig === 'string';
}

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    }
  };
}

function resolveDefaultStorage(): StorageLike {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Fallback for sandboxed/private browser contexts
  }
  return createMemoryStorage();
}

function sanitizeLegacySpellLogV2(raw: unknown, nowMs: number): Record<string, SpellLogEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, SpellLogEntry> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const obj = value as Record<string, unknown>;
    const ruleId = typeof obj.ruleId === 'string' && obj.ruleId.trim() ? obj.ruleId : key;
    const pairKey = typeof obj.pairKey === 'string' ? obj.pairKey : ruleId;
    const rawOutcome = typeof obj.outcome === 'string' ? (obj.outcome as SpellOutcome) : 'neutral';
    const outcome: SpellOutcome = LEGACY_VALID_OUTCOMES.has(rawOutcome) ? rawOutcome : 'neutral';
    const count = Math.max(1, Math.floor(asFiniteNumber(obj.count, 1)));
    const firstDiscoveredAt = asFiniteNumber(obj.firstDiscoveredAt, nowMs);
    const lastUsedAt = Math.max(firstDiscoveredAt, asFiniteNumber(obj.lastUsedAt, firstDiscoveredAt));

    // Exact 6-property shape from v2.2.0 for deterministic SignedSaveEnvelope verification!
    clean[ruleId] = {
      ruleId,
      pairKey,
      outcome,
      count,
      firstDiscoveredAt,
      lastUsedAt
    };
  }
  return clean;
}

function sanitizeSpellLogV3(raw: unknown, nowMs: number): Record<string, SpellLogEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, SpellLogEntry> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const obj = value as Record<string, unknown>;
    const ruleId = typeof obj.ruleId === 'string' && obj.ruleId.trim() ? obj.ruleId : key;
    const pairKey = typeof obj.pairKey === 'string' ? obj.pairKey : ruleId;
    const rawOutcome = typeof obj.outcome === 'string' ? (obj.outcome as SpellOutcome) : 'neutral';
    const outcome: SpellOutcome = VALID_OUTCOMES.has(rawOutcome) ? rawOutcome : 'neutral';
    const count = Math.max(1, Math.floor(asFiniteNumber(obj.count, 1)));
    const firstDiscoveredAt = asFiniteNumber(obj.firstDiscoveredAt, nowMs);
    const lastUsedAt = Math.max(firstDiscoveredAt, asFiniteNumber(obj.lastUsedAt, firstDiscoveredAt));

    const entry: SpellLogEntry = {
      ruleId,
      pairKey,
      outcome,
      count,
      firstDiscoveredAt,
      lastUsedAt
    };

    if (Array.isArray(obj.modesUsed)) {
      const validModes = Array.from(
        new Set(obj.modesUsed.filter((m): m is SpellCastMode => m === 'safe' || m === 'crimson'))
      );
      if (validModes.length > 0) {
        entry.modesUsed = validModes;
      }
    }
    if (typeof obj.crimsonDiscovered === 'boolean') {
      entry.crimsonDiscovered = obj.crimsonDiscovered;
    }
    if (typeof obj.legacy === 'boolean') {
      entry.legacy = obj.legacy;
    }

    clean[ruleId] = entry;
  }
  return clean;
}

function sanitizeChapterChoices(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [choiceId, optionId] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof choiceId === 'string' && choiceId.length > 0 && typeof optionId === 'string' && optionId.length > 0) {
      clean[choiceId] = optionId;
    }
  }
  return clean;
}

function sanitizeConsecutiveFails(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, number> = {};
  for (const [levelId, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof levelId === 'string' && levelId.length > 0) {
      clean[levelId] = Math.max(0, Math.floor(asFiniteNumber(val, 0)));
    }
  }
  return clean;
}

function sanitizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0)));
}

function sanitizeStringRecord(raw: unknown, fallback: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = { ...fallback };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clean;
  }
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key === 'string' && key.length > 0 && typeof val === 'string' && val.length > 0) {
      clean[key] = val;
    }
  }
  return clean;
}

function sanitizeEvidenceRecords(raw: unknown): EvidenceRecord[] {
  if (!Array.isArray(raw)) return [];
  const clean: EvidenceRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const evidenceId = typeof obj.evidenceId === 'string' ? obj.evidenceId.trim() : '';
    const status = typeof obj.status === 'string' ? (obj.status as EvidenceStatus) : null;
    if (!evidenceId || !status || !VALID_EVIDENCE_STATUSES.has(status) || seen.has(evidenceId)) {
      continue;
    }
    seen.add(evidenceId);
    const rec: EvidenceRecord = {
      evidenceId,
      status,
      updatedAtStoryTick: Math.max(0, Math.floor(asFiniteNumber(obj.updatedAtStoryTick, 0)))
    };
    if (typeof obj.source === 'string' && obj.source.length > 0) {
      rec.source = obj.source;
    }
    if (
      obj.note &&
      typeof obj.note === 'object' &&
      !Array.isArray(obj.note) &&
      typeof (obj.note as Record<string, unknown>).ar === 'string' &&
      typeof (obj.note as Record<string, unknown>).en === 'string'
    ) {
      rec.note = {
        ar: (obj.note as Record<string, string>).ar,
        en: (obj.note as Record<string, string>).en
      };
    }
    clean.push(rec);
  }
  return clean;
}

function sanitizePolicies(raw: unknown): TemporaryPolicy[] {
  if (!Array.isArray(raw)) return [];
  const clean: TemporaryPolicy[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const policyId = typeof obj.policyId === 'string' ? obj.policyId.trim() : '';
    const status = typeof obj.status === 'string' ? (obj.status as PolicyStatus) : null;
    if (!policyId || !status || !VALID_POLICY_STATUSES.has(status)) continue;

    const startStoryTick = Math.max(0, Math.floor(asFiniteNumber(obj.startStoryTick, 0)));
    const reviewStoryTick = Math.max(
      startStoryTick,
      Math.floor(asFiniteNumber(obj.reviewStoryTick, startStoryTick + 3))
    );
    const sunsetStoryTick = Math.max(
      reviewStoryTick,
      Math.floor(asFiniteNumber(obj.sunsetStoryTick, reviewStoryTick + 3))
    );

    const stopConditions = Array.isArray(obj.stopConditions)
      ? (safeClone(obj.stopConditions) as ConditionNode[])
      : [];

    const pol: TemporaryPolicy = {
      policyId,
      sourceDecisionId:
        typeof obj.sourceDecisionId === 'string' && obj.sourceDecisionId.length > 0
          ? obj.sourceDecisionId
          : 'unknown',
      purpose: typeof obj.purpose === 'string' ? obj.purpose : '',
      affectedRegions: sanitizeStringArray(obj.affectedRegions),
      startStoryTick,
      reviewStoryTick,
      sunsetStoryTick,
      mitigations: sanitizeStringArray(obj.mitigations),
      oversightActor: typeof obj.oversightActor === 'string' ? obj.oversightActor : '',
      stopConditions,
      autoRenew: false,
      status
    };
    if (typeof obj.alternativePlanId === 'string' && obj.alternativePlanId.length > 0) {
      pol.alternativePlanId = obj.alternativePlanId;
    }
    clean.push(pol);
  }
  return clean;
}

function sanitizePendingConsequences(raw: unknown): PendingConsequence[] {
  if (!Array.isArray(raw)) return [];
  const clean: PendingConsequence[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const pending: PendingConsequence = {
      id,
      dueStoryTick: Math.max(0, Math.floor(asFiniteNumber(obj.dueStoryTick, 0))),
      priority: Math.floor(asFiniteNumber(obj.priority, 0)),
      cascadeDepth: clamp(Math.floor(asFiniteNumber(obj.cascadeDepth, 0)), 0, 4)
    };
    if (typeof obj.sourceDecisionId === 'string' && obj.sourceDecisionId.length > 0) {
      pending.sourceDecisionId = obj.sourceDecisionId;
    }
    clean.push(pending);
  }
  clean.sort(comparePendingConsequences);
  return clean;
}

function sanitizeDecisionLedger(raw: unknown): DecisionLedgerEntry[] {
  if (!Array.isArray(raw)) return [];
  const clean: DecisionLedgerEntry[] = [];
  let seqFallback = 0;

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawDecisionId = typeof obj.decisionId === 'string' ? obj.decisionId.trim() : '';
    const choiceId = typeof obj.choiceId === 'string' ? obj.choiceId.trim() : '';
    if (!rawDecisionId || !choiceId) continue;

    seqFallback += 1;
    const sequence = Math.max(1, Math.floor(asFiniteNumber(obj.sequence, seqFallback)));
    const storyTick = Math.max(0, Math.floor(asFiniteNumber(obj.storyTick, 0)));

    const evidenceSnapshot: Array<{ evidenceId: string; status: EvidenceStatus }> = [];
    if (Array.isArray(obj.evidenceSnapshot)) {
      for (const snap of obj.evidenceSnapshot) {
        if (!snap || typeof snap !== 'object' || Array.isArray(snap)) continue;
        const sObj = snap as Record<string, unknown>;
        if (
          typeof sObj.evidenceId === 'string' &&
          sObj.evidenceId.length > 0 &&
          typeof sObj.status === 'string' &&
          VALID_EVIDENCE_STATUSES.has(sObj.status as EvidenceStatus)
        ) {
          evidenceSnapshot.push({
            evidenceId: sObj.evidenceId,
            status: sObj.status as EvidenceStatus
          });
        }
      }
    }

    const rawEffects =
      obj.effectsApplied && typeof obj.effectsApplied === 'object' && !Array.isArray(obj.effectsApplied)
        ? (obj.effectsApplied as Record<string, unknown>)
        : {};
    const effectsApplied: DecisionEffectsApplied = {
      factsSet: sanitizeStringArray(rawEffects.factsSet),
      consequencesScheduled: sanitizeStringArray(rawEffects.consequencesScheduled)
    };
    if (typeof rawEffects.policyCreated === 'string' && rawEffects.policyCreated.length > 0) {
      effectsApplied.policyCreated = rawEffects.policyCreated;
    }
    const terminated = sanitizeStringArray(rawEffects.policiesTerminated);
    if (terminated.length > 0) {
      effectsApplied.policiesTerminated = terminated;
    }
    if (
      rawEffects.narrativeDelta &&
      typeof rawEffects.narrativeDelta === 'object' &&
      !Array.isArray(rawEffects.narrativeDelta)
    ) {
      const ndRaw = rawEffects.narrativeDelta as Record<string, unknown>;
      const nd: NonNullable<DecisionEffectsApplied['narrativeDelta']> = {};
      if (typeof ndRaw.soul === 'number' && Number.isFinite(ndRaw.soul)) nd.soul = ndRaw.soul;
      if (typeof ndRaw.sanity === 'number' && Number.isFinite(ndRaw.sanity)) nd.sanity = ndRaw.sanity;
      if (typeof ndRaw.knowledge === 'number' && Number.isFinite(ndRaw.knowledge)) {
        nd.knowledge = ndRaw.knowledge;
      }
      if (typeof ndRaw.mercyChoices === 'number' && Number.isFinite(ndRaw.mercyChoices)) {
        nd.mercyChoices = ndRaw.mercyChoices;
      }
      if (typeof ndRaw.leaveChoices === 'number' && Number.isFinite(ndRaw.leaveChoices)) {
        nd.leaveChoices = ndRaw.leaveChoices;
      }
      if (Object.keys(nd).length > 0) {
        effectsApplied.narrativeDelta = nd;
      }
    }

    const entry: DecisionLedgerEntry = {
      decisionId: resolveDecisionAlias(rawDecisionId),
      choiceId,
      sequence,
      chapterId:
        typeof obj.chapterId === 'string' && obj.chapterId.length > 0
          ? obj.chapterId
          : 'unknown_chapter',
      storyTick,
      evidenceSnapshot,
      companionsPresent: sanitizeStringArray(obj.companionsPresent),
      effectsApplied
    };
    if (obj.legacyRecord === true) {
      entry.legacyRecord = true;
    }
    clean.push(entry);
  }

  return clean;
}

/**
 * Sanitizes WorldState strictly WITHOUT touching wall-clock `nowMs` (`storyTick` is 100% isolated from `Date.now()`).
 */
function sanitizeWorldState(raw: unknown, rewardedSpellKnowledgeKeys: string[]): WorldState {
  const defaults = createDefaultWorldState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...defaults,
      rewardedSpellKnowledgeKeys: [...rewardedSpellKnowledgeKeys]
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawNet =
    obj.network && typeof obj.network === 'object' && !Array.isArray(obj.network)
      ? (obj.network as Record<string, unknown>)
      : {};
  const rawRegions =
    obj.regions && typeof obj.regions === 'object' && !Array.isArray(obj.regions)
      ? (obj.regions as Record<string, unknown>)
      : {};

  const regions: WorldState['regions'] = {};
  for (const [rKey, defVal] of Object.entries(defaults.regions)) {
    const rObj =
      rawRegions[rKey] && typeof rawRegions[rKey] === 'object' && !Array.isArray(rawRegions[rKey])
        ? (rawRegions[rKey] as Record<string, unknown>)
        : {};
    regions[rKey] = {
      stability: clamp(asFiniteNumber(rObj.stability, defVal.stability), 0, 100),
      services: clamp(asFiniteNumber(rObj.services, defVal.services), 0, 100)
    };
  }
  for (const [rKey, rVal] of Object.entries(rawRegions)) {
    if (rKey in regions || !rVal || typeof rVal !== 'object' || Array.isArray(rVal)) continue;
    const rObj = rVal as Record<string, unknown>;
    regions[rKey] = {
      stability: clamp(asFiniteNumber(rObj.stability, 50), 0, 100),
      services: clamp(asFiniteNumber(rObj.services, 50), 0, 100)
    };
  }

  const mergedSpellKeys = Array.from(
    new Set([...rewardedSpellKnowledgeKeys, ...sanitizeStringArray(obj.rewardedSpellKnowledgeKeys)])
  );

  return {
    // Strictly isolated from Date.now() / nowMs!
    storyTick: Math.max(0, Math.floor(asFiniteNumber(obj.storyTick, 0))),
    facts: sanitizeStringArray(obj.facts),
    network: {
      heartEfficiency: clamp(
        asFiniteNumber(rawNet.heartEfficiency, defaults.network.heartEfficiency),
        0,
        100
      ),
      solarisLoad: clamp(asFiniteNumber(rawNet.solarisLoad, defaults.network.solarisLoad), 0, 100),
      astralDrain: clamp(asFiniteNumber(rawNet.astralDrain, defaults.network.astralDrain), 0, 100)
    },
    regions,
    institutions: sanitizeStringRecord(obj.institutions, defaults.institutions),
    factions: sanitizeStringRecord(obj.factions, defaults.factions),
    royalFamily: sanitizeStringRecord(obj.royalFamily, defaults.royalFamily),
    activePolicies: sanitizePolicies(obj.activePolicies),
    evidence: sanitizeEvidenceRecords(obj.evidence),
    companionsPresent: CompanionSystem.sanitizeActiveCompanions(obj.companionsPresent, false),
    pendingConsequences: sanitizePendingConsequences(obj.pendingConsequences),
    completedConsequenceIds: sanitizeStringArray(obj.completedConsequenceIds),
    rewardedSpellKnowledgeKeys: mergedSpellKeys,
    storyTickAdvancedLevelIds: sanitizeStringArray(obj.storyTickAdvancedLevelIds)
  };
}

/**
 * Exact v2.2.0 sanitizer preserved strictly so SignedSaveEnvelope verification on `kol_save_v2_2`
 * computes the exact same canonical hash before migrating to `kol_save_v3_0`.
 */
export function sanitizeV2SaveData(raw: unknown, nowMs = Date.now()): LegacyGameSaveDataV2 {
  const defaults = createDefaultSaveData(nowMs);
  const fallbackV2: LegacyGameSaveDataV2 = {
    schemaVersion: LEGACY_SAVE_SCHEMA_VERSION,
    language: defaults.language,
    currentWorldId: defaults.currentWorldId,
    currentLevelId: defaults.currentLevelId,
    unlockedLevelIds: [...defaults.unlockedLevelIds],
    rewardedLevelIds: [],
    chapterChoicesMade: {},
    consecutiveFailsByLevel: {},
    vitals: { ...defaults.vitals },
    narrative: { ...defaults.narrative },
    spellLog: {},
    insightBonusClaimed: false,
    settings: { ...defaults.settings },
    curseTriggered: false,
    bloodDebugEnabled: false
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallbackV2;
  }

  const obj = raw as Record<string, unknown>;
  const rawVitals =
    obj.vitals && typeof obj.vitals === 'object' && !Array.isArray(obj.vitals)
      ? (obj.vitals as Record<string, unknown>)
      : {};
  const rawNarrative =
    obj.narrative && typeof obj.narrative === 'object' && !Array.isArray(obj.narrative)
      ? (obj.narrative as Record<string, unknown>)
      : {};
  const rawSettings =
    obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
      ? (obj.settings as Record<string, unknown>)
      : {};

  const maxHp = clamp(asFiniteNumber(rawVitals.maxHp, VITAL_DEFAULTS.maxHp), 1, 999);
  const maxMana = clamp(asFiniteNumber(rawVitals.maxMana, VITAL_DEFAULTS.maxMana), 1, 999);
  const maxFatigue = clamp(asFiniteNumber(rawVitals.maxFatigue, VITAL_DEFAULTS.maxFatigue), 1, 999);

  const unlockedRaw = sanitizeStringArray(obj.unlockedLevelIds);
  const unlockedLevelIds = unlockedRaw.length > 0 ? unlockedRaw : fallbackV2.unlockedLevelIds;

  const lastSessionAt = asFiniteNumber(rawVitals.lastSessionAt, nowMs);
  const maxSeenWallClockMs = Math.max(
    lastSessionAt,
    asFiniteNumber(rawVitals.maxSeenWallClockMs, lastSessionAt)
  );

  return {
    schemaVersion: LEGACY_SAVE_SCHEMA_VERSION,
    language: asLanguage(obj.language, fallbackV2.language),
    currentWorldId: clamp(Math.floor(asFiniteNumber(obj.currentWorldId, fallbackV2.currentWorldId)), 1, 4),
    currentLevelId:
      typeof obj.currentLevelId === 'string' && obj.currentLevelId.trim().length > 0
        ? obj.currentLevelId
        : fallbackV2.currentLevelId,
    unlockedLevelIds,
    rewardedLevelIds: sanitizeStringArray(obj.rewardedLevelIds),
    chapterChoicesMade: sanitizeChapterChoices(obj.chapterChoicesMade),
    consecutiveFailsByLevel: sanitizeConsecutiveFails(obj.consecutiveFailsByLevel),
    vitals: {
      hp: clamp(asFiniteNumber(rawVitals.hp, fallbackV2.vitals.hp), 0, maxHp),
      maxHp,
      mana: clamp(asFiniteNumber(rawVitals.mana, fallbackV2.vitals.mana), 0, maxMana),
      maxMana,
      fatigue: clamp(asFiniteNumber(rawVitals.fatigue, fallbackV2.vitals.fatigue), 0, maxFatigue),
      maxFatigue,
      elixirs: clamp(Math.floor(asFiniteNumber(rawVitals.elixirs, fallbackV2.vitals.elixirs)), 0, 99),
      lastSessionAt,
      maxSeenWallClockMs
    },
    narrative: {
      soul: clamp(asFiniteNumber(rawNarrative.soul, fallbackV2.narrative.soul), 0, 100),
      sanity: clamp(asFiniteNumber(rawNarrative.sanity, fallbackV2.narrative.sanity), 0, 100),
      knowledge: clamp(asFiniteNumber(rawNarrative.knowledge, fallbackV2.narrative.knowledge), 0, 100),
      deaths: Math.max(0, Math.floor(asFiniteNumber(rawNarrative.deaths, fallbackV2.narrative.deaths))),
      forbiddenMerges: Math.max(
        0,
        Math.floor(asFiniteNumber(rawNarrative.forbiddenMerges, fallbackV2.narrative.forbiddenMerges))
      ),
      mercyChoices: Math.max(
        0,
        Math.floor(asFiniteNumber(rawNarrative.mercyChoices, fallbackV2.narrative.mercyChoices))
      ),
      leaveChoices: Math.max(
        0,
        Math.floor(asFiniteNumber(rawNarrative.leaveChoices, fallbackV2.narrative.leaveChoices))
      ),
      motherEchoUsed: asBoolean(rawNarrative.motherEchoUsed, fallbackV2.narrative.motherEchoUsed)
    },
    spellLog: sanitizeLegacySpellLogV2(obj.spellLog, nowMs),
    insightBonusClaimed: asBoolean(obj.insightBonusClaimed, fallbackV2.insightBonusClaimed),
    settings: {
      mutedSfx: asBoolean(rawSettings.mutedSfx, fallbackV2.settings.mutedSfx),
      mutedMusic: asBoolean(rawSettings.mutedMusic, fallbackV2.settings.mutedMusic),
      reducedMotion: asBoolean(rawSettings.reducedMotion, fallbackV2.settings.reducedMotion)
    },
    curseTriggered: asBoolean(obj.curseTriggered, fallbackV2.curseTriggered),
    bloodDebugEnabled: asBoolean(obj.bloodDebugEnabled, fallbackV2.bloodDebugEnabled)
  };
}

/**
 * Explicit 16 -> v2 Spell Log migration using `legacySpellLogMigration` (NEVER mechanical tile mapping).
 * Preserves semantic meaning (e.g. rule_leaf_purify -> int_water_light safe) and avoids collisions
 * (rule_blood_basic -> legacy_crimson_strike vs rule_crimson_storm -> int_fire_fire crimson).
 */
export function migrateLegacySpellLog(
  legacyLog: Record<string, SpellLogEntry>
): Record<string, SpellLogEntry> {
  const migrated: Record<string, SpellLogEntry> = {};

  for (const [rawKey, entry] of Object.entries(legacyLog)) {
    const sourceRuleId = entry.ruleId || rawKey;
    const mapping = LEGACY_SPELL_LOG_MIGRATION[sourceRuleId];

    if (!mapping) {
      // Already a v2 ruleId or custom entry: preserve safely
      const existing = migrated[sourceRuleId];
      if (!existing) {
        migrated[sourceRuleId] = {
          ...entry,
          modesUsed: entry.modesUsed ?? [entry.outcome === 'crimson' || entry.outcome === 'crimson_overload' ? 'crimson' : 'safe'],
          crimsonDiscovered:
            entry.crimsonDiscovered ?? (entry.outcome === 'crimson' || entry.outcome === 'crimson_overload')
        };
      }
      continue;
    }

    const targetId = mapping.targetId;
    const interaction = getInteractionById(targetId);
    const targetPairKey = interaction
      ? makeCanonicalPairKey(interaction.elements[0], interaction.elements[1])
      : entry.pairKey;
    const mappedOutcome: SpellOutcome =
      mapping.mode === 'crimson'
        ? 'crimson_overload'
        : entry.outcome === 'crimson'
          ? 'safe'
          : entry.outcome;

    const existing = migrated[targetId];
    if (existing) {
      const mergedModes = Array.from(new Set<SpellCastMode>([...(existing.modesUsed ?? []), mapping.mode]));
      existing.count += entry.count;
      existing.firstDiscoveredAt = Math.min(existing.firstDiscoveredAt, entry.firstDiscoveredAt);
      existing.lastUsedAt = Math.max(existing.lastUsedAt, entry.lastUsedAt);
      existing.modesUsed = mergedModes;
      existing.crimsonDiscovered = Boolean(existing.crimsonDiscovered || mapping.mode === 'crimson');
      if (mapping.mode === 'crimson') {
        existing.outcome = 'crimson_overload';
      }
    } else {
      migrated[targetId] = {
        ruleId: targetId,
        pairKey: targetPairKey,
        outcome: mappedOutcome,
        count: entry.count,
        firstDiscoveredAt: entry.firstDiscoveredAt,
        lastUsedAt: entry.lastUsedAt,
        modesUsed: [mapping.mode],
        crimsonDiscovered: mapping.mode === 'crimson',
        legacy: mapping.legacy
      };
    }
  }

  return migrated;
}

/**
 * Pure v2.2 -> v3.0 save migration preserving vitals (including maxSeenWallClockMs),
 * narrative, rewardedLevelIds, chapterChoicesMade, settings, migrated spellLog,
 * one-time deterministic legacy DecisionLedger entries (`legacyRecord: true`),
 * and fresh WorldState (`storyTick: 0`, completely isolated from `Date.now()`).
 */
export function migrateV1ToV2Save(
  v2Save: LegacyGameSaveDataV2,
  nowMs = Date.now()
): GameSaveData {
  return sanitizeSaveData(
    {
      ...v2Save,
      schemaVersion: SAVE_SCHEMA_VERSION,
      rewardedSpellKnowledgeKeys: [],
      decisionLedger: migrateLegacyChapterChoices(v2Save.chapterChoicesMade),
      worldState: createDefaultWorldState(),
      spellLog: migrateLegacySpellLog(v2Save.spellLog)
    },
    nowMs
  );
}

export function sanitizeSaveData(raw: unknown, nowMs = Date.now()): GameSaveData {
  const defaults = createDefaultSaveData(nowMs);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }

  const obj = raw as Record<string, unknown>;
  const rawVitals =
    obj.vitals && typeof obj.vitals === 'object' && !Array.isArray(obj.vitals)
      ? (obj.vitals as Record<string, unknown>)
      : {};
  const rawNarrative =
    obj.narrative && typeof obj.narrative === 'object' && !Array.isArray(obj.narrative)
      ? (obj.narrative as Record<string, unknown>)
      : {};
  const rawSettings =
    obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
      ? (obj.settings as Record<string, unknown>)
      : {};

  const maxHp = clamp(asFiniteNumber(rawVitals.maxHp, VITAL_DEFAULTS.maxHp), 1, 999);
  const maxMana = clamp(asFiniteNumber(rawVitals.maxMana, VITAL_DEFAULTS.maxMana), 1, 999);
  const maxFatigue = clamp(asFiniteNumber(rawVitals.maxFatigue, VITAL_DEFAULTS.maxFatigue), 1, 999);

  const unlockedRaw = sanitizeStringArray(obj.unlockedLevelIds);
  const unlockedLevelIds = unlockedRaw.length > 0 ? unlockedRaw : defaults.unlockedLevelIds;

  const lastSessionAt = asFiniteNumber(rawVitals.lastSessionAt, nowMs);
  const maxSeenWallClockMs = Math.max(
    lastSessionAt,
    asFiniteNumber(rawVitals.maxSeenWallClockMs, lastSessionAt)
  );
  const rewardedSpellKnowledgeKeys = sanitizeStringArray(obj.rewardedSpellKnowledgeKeys);
  const worldState = sanitizeWorldState(obj.worldState, rewardedSpellKnowledgeKeys);

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    language: asLanguage(obj.language, defaults.language),
    currentWorldId: clamp(Math.floor(asFiniteNumber(obj.currentWorldId, defaults.currentWorldId)), 1, 4),
    currentLevelId:
      typeof obj.currentLevelId === 'string' && obj.currentLevelId.trim().length > 0
        ? obj.currentLevelId
        : defaults.currentLevelId,
    unlockedLevelIds,
    rewardedLevelIds: sanitizeStringArray(obj.rewardedLevelIds),
    rewardedSpellKnowledgeKeys: worldState.rewardedSpellKnowledgeKeys,
    chapterChoicesMade: sanitizeChapterChoices(obj.chapterChoicesMade),
    decisionLedger: sanitizeDecisionLedger(obj.decisionLedger),
    worldState,
    consecutiveFailsByLevel: sanitizeConsecutiveFails(obj.consecutiveFailsByLevel),
    vitals: {
      hp: clamp(asFiniteNumber(rawVitals.hp, defaults.vitals.hp), 0, maxHp),
      maxHp,
      mana: clamp(asFiniteNumber(rawVitals.mana, defaults.vitals.mana), 0, maxMana),
      maxMana,
      fatigue: clamp(asFiniteNumber(rawVitals.fatigue, defaults.vitals.fatigue), 0, maxFatigue),
      maxFatigue,
      elixirs: clamp(Math.floor(asFiniteNumber(rawVitals.elixirs, defaults.vitals.elixirs)), 0, 99),
      lastSessionAt,
      maxSeenWallClockMs
    },
    narrative: {
      soul: clamp(asFiniteNumber(rawNarrative.soul, defaults.narrative.soul), 0, 100),
      sanity: clamp(asFiniteNumber(rawNarrative.sanity, defaults.narrative.sanity), 0, 100),
      knowledge: clamp(asFiniteNumber(rawNarrative.knowledge, defaults.narrative.knowledge), 0, 100),
      deaths: Math.max(0, Math.floor(asFiniteNumber(rawNarrative.deaths, defaults.narrative.deaths))),
      forbiddenMerges: Math.max(
        0,
        Math.floor(asFiniteNumber(rawNarrative.forbiddenMerges, defaults.narrative.forbiddenMerges))
      ),
      mercyChoices: Math.max(
        0,
        Math.floor(asFiniteNumber(rawNarrative.mercyChoices, defaults.narrative.mercyChoices))
      ),
      leaveChoices: Math.max(
        0,
        Math.floor(asFiniteNumber(rawNarrative.leaveChoices, defaults.narrative.leaveChoices))
      ),
      motherEchoUsed: asBoolean(rawNarrative.motherEchoUsed, defaults.narrative.motherEchoUsed)
    },
    spellLog: sanitizeSpellLogV3(obj.spellLog, nowMs),
    insightBonusClaimed: asBoolean(obj.insightBonusClaimed, defaults.insightBonusClaimed),
    settings: {
      mutedSfx: asBoolean(rawSettings.mutedSfx, defaults.settings.mutedSfx),
      mutedMusic: asBoolean(rawSettings.mutedMusic, defaults.settings.mutedMusic),
      reducedMotion: asBoolean(rawSettings.reducedMotion, defaults.settings.reducedMotion)
    },
    curseTriggered: asBoolean(obj.curseTriggered, defaults.curseTriggered),
    bloodDebugEnabled: asBoolean(obj.bloodDebugEnabled, defaults.bloodDebugEnabled)
  };
}

export class SaveSystem {
  private readonly storage: StorageLike;
  private readonly storageKey: string;
  private readonly legacyStorageKey: string;

  constructor(
    storage?: StorageLike,
    storageKey = SAVE_STORAGE_KEY,
    legacyStorageKey = LEGACY_SAVE_STORAGE_KEY
  ) {
    this.storage = storage ?? resolveDefaultStorage();
    this.storageKey = storageKey;
    this.legacyStorageKey = legacyStorageKey;
  }

  public hasExistingSave(): boolean {
    try {
      if (this.storage.getItem(this.storageKey) !== null) {
        return true;
      }
      if (this.legacyStorageKey && this.legacyStorageKey !== this.storageKey) {
        return this.storage.getItem(this.legacyStorageKey) !== null;
      }
      return false;
    } catch {
      return false;
    }
  }

  public hasSave(): boolean {
    return this.hasExistingSave();
  }

  public load(nowMs = Date.now()): GameSaveData {
    try {
      // 1. Primary v3.0 save slot (`kol_save_v3_0`)
      const serialized = this.storage.getItem(this.storageKey);
      if (serialized) {
        return this.parsePrimarySlot(serialized, nowMs);
      }

      // 2. Read-only one-time migration from `kol_save_v2_2` (NEVER deletes or mutates `kol_save_v2_2`!)
      if (this.legacyStorageKey && this.legacyStorageKey !== this.storageKey) {
        const legacySerialized = this.storage.getItem(this.legacyStorageKey);
        if (legacySerialized) {
          return this.loadAndMigrateLegacySlot(legacySerialized, nowMs);
        }
      }

      return createDefaultSaveData(nowMs);
    } catch {
      return createDefaultSaveData(nowMs);
    }
  }

  private parsePrimarySlot(serialized: string, nowMs: number): GameSaveData {
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createDefaultSaveData(nowMs);
    }

    if (isSignedSaveEnvelope(parsed)) {
      const sanitizedPayload = sanitizeSaveData(parsed.payload, nowMs);
      const expectedSig = computeSaveIntegritySig(sanitizedPayload);
      if (parsed.sig !== expectedSig) {
        return createDefaultSaveData(nowMs);
      }
      return sanitizedPayload;
    }

    // Reject partially malformed envelope objects (e.g. stripped `sig` from `{ v: 1, payload }`)
    if ('v' in (parsed as Record<string, unknown>) && 'payload' in (parsed as Record<string, unknown>)) {
      return createDefaultSaveData(nowMs);
    }

    // One-time seamless wrap for unwrapped save objects placed directly into primary slot
    const wrapped = sanitizeSaveData(parsed, nowMs);
    this.save(wrapped);
    return wrapped;
  }

  private loadAndMigrateLegacySlot(legacySerialized: string, nowMs: number): GameSaveData {
    const parsed: unknown = JSON.parse(legacySerialized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createDefaultSaveData(nowMs);
    }

    let verifiedV2: LegacyGameSaveDataV2;

    if (isSignedSaveEnvelope(parsed)) {
      // CRITICAL: verify signature against v2.2 sanitizer BEFORE any v3.0 upgrade!
      const v2Sanitized = sanitizeV2SaveData(parsed.payload, nowMs);
      const expectedSig = computeSaveIntegritySig(v2Sanitized);
      if (parsed.sig !== expectedSig) {
        // Forged or corrupted kol_save_v2_2 envelope -> reject without migrating!
        return createDefaultSaveData(nowMs);
      }
      verifiedV2 = v2Sanitized;
    } else if ('v' in (parsed as Record<string, unknown>) && 'payload' in (parsed as Record<string, unknown>)) {
      // Malformed envelope missing `sig` -> reject!
      return createDefaultSaveData(nowMs);
    } else {
      // Pre-envelope v1.0 unwrapped save
      verifiedV2 = sanitizeV2SaveData(parsed, nowMs);
    }

    const upgraded = migrateV1ToV2Save(verifiedV2, nowMs);
    // Persist ONLY into kol_save_v3_0; kol_save_v2_2 stays strictly read-only for v1.0 rollback safety!
    this.save(upgraded);
    return upgraded;
  }

  public save(data: GameSaveData): boolean {
    try {
      const sanitized = sanitizeSaveData(data, data.vitals.lastSessionAt);
      sanitized.schemaVersion = SAVE_SCHEMA_VERSION;
      const envelope: SignedSaveEnvelope<GameSaveData> = {
        v: 1,
        payload: sanitized,
        sig: computeSaveIntegritySig(sanitized)
      };
      this.storage.setItem(this.storageKey, JSON.stringify(envelope));
      return true;
    } catch {
      return false;
    }
  }

  public touchSessionTimestamp(data: GameSaveData, nowMs = Date.now()): GameSaveData {
    data.vitals.lastSessionAt = nowMs;
    data.vitals.maxSeenWallClockMs = Math.max(data.vitals.maxSeenWallClockMs ?? nowMs, nowMs);
    this.save(data);
    return data;
  }

  public clear(): void {
    try {
      // Never delete `kol_save_v2_2` so v1.0 rollback remains intact
      this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage removal errors
    }
  }

  public reset(nowMs = Date.now()): GameSaveData {
    // Write a clean, signed empty v3.0 save directly into `kol_save_v3_0` so a subsequent
    // `load()` NEVER falls back to read-only `kol_save_v2_2` and re-imports old legacy choices!
    const fresh = createDefaultSaveData(nowMs);
    this.save(fresh);
    return fresh;
  }
}
