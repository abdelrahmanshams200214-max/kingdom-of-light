import {
  createDefaultSaveData,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  VITAL_DEFAULTS
} from '../config/balance';
import type {
  GameSaveData,
  Language,
  SpellLogEntry,
  SpellOutcome,
  StorageLike
} from '../types/gameTypes';

/**
 * Integrity Envelope v1:
 * Wraps localStorage save data inside `{ v: 1, payload, sig }` with a deterministic
 * dual-lane 64-bit FNV-1a integrity tag over canonical key-sorted JSON.
 *
 * Security Note: Because all client-side offline games keep verification logic in the client,
 * this envelope deters casual localStorage edits and detects accidental storage corruption—
 * it is NOT intended as a cryptographic defense against a rooted device or reverse-engineering attacker.
 */
export interface SignedSaveEnvelope {
  v: 1;
  payload: GameSaveData;
  sig: string;
}

const SAVE_INTEGRITY_APP_SALT = 'kol_save_envelope_v1::seal_of_light_7f3a9c2e';

const VALID_OUTCOMES: ReadonlySet<SpellOutcome> = new Set<SpellOutcome>([
  'amplify',
  'cancel',
  'purify',
  'freeze',
  'drain',
  'crimson',
  'sequence_bonus',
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

export function computeSaveIntegritySig(payload: GameSaveData): string {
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

function isSignedSaveEnvelope(raw: unknown): raw is SignedSaveEnvelope {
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

function sanitizeSpellLog(raw: unknown, nowMs: number): Record<string, SpellLogEntry> {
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

  const unlockedRaw = Array.isArray(obj.unlockedLevelIds)
    ? obj.unlockedLevelIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
  const unlockedLevelIds =
    unlockedRaw.length > 0 ? Array.from(new Set(unlockedRaw)) : defaults.unlockedLevelIds;

  const rewardedRaw = Array.isArray(obj.rewardedLevelIds)
    ? obj.rewardedLevelIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
  const rewardedLevelIds = Array.from(new Set(rewardedRaw));

  const lastSessionAt = asFiniteNumber(rawVitals.lastSessionAt, nowMs);
  const maxSeenWallClockMs = Math.max(
    lastSessionAt,
    asFiniteNumber(rawVitals.maxSeenWallClockMs, lastSessionAt)
  );

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    language: asLanguage(obj.language, defaults.language),
    currentWorldId: clamp(Math.floor(asFiniteNumber(obj.currentWorldId, defaults.currentWorldId)), 1, 4),
    currentLevelId:
      typeof obj.currentLevelId === 'string' && obj.currentLevelId.trim().length > 0
        ? obj.currentLevelId
        : defaults.currentLevelId,
    unlockedLevelIds,
    rewardedLevelIds,
    chapterChoicesMade: sanitizeChapterChoices(obj.chapterChoicesMade),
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
    spellLog: sanitizeSpellLog(obj.spellLog, nowMs),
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

  constructor(storage?: StorageLike, storageKey = SAVE_STORAGE_KEY) {
    this.storage = storage ?? resolveDefaultStorage();
    this.storageKey = storageKey;
  }

  public hasExistingSave(): boolean {
    try {
      return this.storage.getItem(this.storageKey) !== null;
    } catch {
      return false;
    }
  }

  public hasSave(): boolean {
    return this.hasExistingSave();
  }

  public load(nowMs = Date.now()): GameSaveData {
    try {
      const serialized = this.storage.getItem(this.storageKey);
      if (!serialized) {
        return createDefaultSaveData(nowMs);
      }
      const parsed: unknown = JSON.parse(serialized);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return createDefaultSaveData(nowMs);
      }

      if (isSignedSaveEnvelope(parsed)) {
        const sanitizedPayload = sanitizeSaveData(parsed.payload, nowMs);
        const expectedSig = computeSaveIntegritySig(sanitizedPayload);
        if (parsed.sig !== expectedSig) {
          // Envelope payload or signature was tampered with / corrupted -> fall back safely
          return createDefaultSaveData(nowMs);
        }
        return sanitizedPayload;
      }

      // Reject partially malformed envelope objects (e.g. someone stripped `sig` from `{ v: 1, payload }`)
      if ('v' in (parsed as Record<string, unknown>) && 'payload' in (parsed as Record<string, unknown>)) {
        return createDefaultSaveData(nowMs);
      }

      // One-time seamless migration from legacy unwrapped save data so existing players keep their progress
      const migrated = sanitizeSaveData(parsed, nowMs);
      this.save(migrated);
      return migrated;
    } catch {
      return createDefaultSaveData(nowMs);
    }
  }

  public save(data: GameSaveData): boolean {
    try {
      const sanitized = sanitizeSaveData(data, data.vitals.lastSessionAt);
      sanitized.schemaVersion = SAVE_SCHEMA_VERSION;
      const envelope: SignedSaveEnvelope = {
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
      this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage removal errors
    }
  }

  public reset(nowMs = Date.now()): GameSaveData {
    this.clear();
    const fresh = createDefaultSaveData(nowMs);
    this.save(fresh);
    return fresh;
  }
}
