import { describe, expect, it } from 'vitest';
import specV2CoreJson from '../specs/v2/05_V2_CORE_DATA_SCHEMA.json';
import srcV2CoreJson from '../src/data/v2_core.json';
import {
  checkV2BalanceParity,
  ELEMENTS,
  GRIMOIRE_RULES,
  LEGACY_SAVE_STORAGE_KEY,
  NARRATIVE_DEFAULTS,
  OVERHEAT_CONFIG,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY
} from '../src/config/balance';
import {
  computeSaveIntegritySig,
  migrateLegacySpellLog,
  sanitizeV2SaveData,
  SaveSystem
} from '../src/core/SaveSystem';
import { SpellLogSystem } from '../src/core/SpellLogSystem';
import {
  createPerLevelMagicCapState,
  getAllInteractions,
  getSoulAffectingInteractions,
  lookupInteraction,
  resolveInteractionVariant
} from '../src/magic/ElementMatrix';
import {
  getEffectiveLevelElements,
  V2_ELEMENT_IDS,
  WORLD_ELEMENT_SCHEDULE
} from '../src/magic/ElementSystem';
import { BoardModel } from '../src/systems/match3/BoardModel';
import { JuiceController } from '../src/systems/match3/JuiceController';
import { MagicSynthesisEngine } from '../src/systems/match3/MagicSynthesisEngine';
import { WeightedSpawner } from '../src/systems/match3/WeightedSpawner';
import type { ElementType, SpellLogEntry, StorageLike } from '../src/types/gameTypes';

function makeStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) ?? null) : null),
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    }
  };
}

describe('V2-A: Neutral 6-Element Matrix, Crimson Overload, Loop Caps & Signed Save Migration', () => {
  it('maintains v2_core.json structural schema alignment with specs/v2 and passes checkV2BalanceParity()', () => {
    expect(srcV2CoreJson.schemaVersion).toBe(specV2CoreJson.schemaVersion);
    expect(srcV2CoreJson.elements).toEqual(specV2CoreJson.elements);
    expect(srcV2CoreJson.interactions).toEqual(specV2CoreJson.interactions);
    expect(srcV2CoreJson.crimsonOverloadModifier).toEqual(specV2CoreJson.crimsonOverloadModifier);
    expect(srcV2CoreJson.worldElementSchedule).toHaveLength(specV2CoreJson.worldElementSchedule.length);
    expect(srcV2CoreJson.meta.fatiguePerMove).toBe(0.62);

    const parity = checkV2BalanceParity();
    expect(parity.errors).toEqual([]);
    expect(parity.ok).toBe(true);

    expect(NARRATIVE_DEFAULTS.grimoireInsightThreshold).toBe(13);
    expect(OVERHEAT_CONFIG).toEqual({
      element: 'FIRE',
      consecutiveMovesThreshold: 3,
      hpDelta: -5,
      soulDelta: 0,
      fatigueSpike: 6
    });
    expect(SAVE_STORAGE_KEY).toBe('kol_save_v3_0');
    expect(LEGACY_SAVE_STORAGE_KEY).toBe('kol_save_v2_2');
    expect(SAVE_SCHEMA_VERSION).toBe('3.0.0');
  });

  it('enforces 6 morally neutral elements, AIR #64748B deferred from W1, and SHADOW Arabic name "الظّلّ"', () => {
    expect(ELEMENTS).toHaveLength(6);
    expect(ELEMENTS.every((e) => e.morallyNeutral === true)).toBe(true);

    const air = ELEMENTS.find((e) => e.id === 'AIR')!;
    expect(air.colorHex).toBe('#64748B');
    expect(air.coreColorHex).toBe('#F8FAFC');
    expect(air.strokeColorHex).toBe('#0F172A');
    expect(air.strokeWidthPx).toBe(2);
    expect(air.deferredFromWorld1).toBe(true);

    const shadow = ELEMENTS.find((e) => e.id === 'SHADOW')!;
    expect(shadow.name.ar).toBe('الظّلّ');

    // AIR must be strictly absent from all W1 stages (w1_l1..w1_l5)
    for (const id of ['w1_l1', 'w1_l2', 'w1_l3', 'w1_l4', 'w1_l5']) {
      const allowed = getEffectiveLevelElements(id);
      expect(allowed).not.toContain('AIR');
    }
    // AIR enters in W2 on dark backdrop
    expect(getEffectiveLevelElements('w2_l1')).toContain('AIR');
    expect(WORLD_ELEMENT_SCHEDULE.find((s) => s.levelId === 'w3_l3')?.movesLimit).toBe(30);
    expect(WORLD_ELEMENT_SCHEDULE.find((s) => s.levelId === 'w3_l4')?.movesLimit).toBe(28);
  });

  it('validates all 21/21 unique unordered pairs (15 distinct + 6 self), 5 soulAffecting only, 0 negative safe scores, and no stacked defaultPenalty', () => {
    const all = getAllInteractions();
    expect(all).toHaveLength(21);
    expect(GRIMOIRE_RULES).toHaveLength(21);

    // Exactly 5 soulAffecting recipes
    const soulRecipes = getSoulAffectingInteractions();
    expect(soulRecipes.map((r) => r.id).sort()).toEqual([
      'int_earth_shadow',
      'int_fire_light',
      'int_fire_shadow',
      'int_light_shadow',
      'int_shadow_shadow'
    ]);

    // Check every pair (i <= j) out of the 6 elements = 21 unique unordered pairs
    const seenIds = new Set<string>();
    for (let i = 0; i < V2_ELEMENT_IDS.length; i++) {
      for (let j = i; j < V2_ELEMENT_IDS.length; j++) {
        const a = V2_ELEMENT_IDS[i];
        const b = V2_ELEMENT_IDS[j];
        const found = lookupInteraction(a, b);
        expect(found).not.toBeNull();
        expect(lookupInteraction(b, a)?.id).toBe(found!.id);
        seenIds.add(found!.id);

        // Zero negative scores in safe mode
        expect(found!.safe.score).toBeGreaterThanOrEqual(0);
        // Zero free HP healing in crimson mode
        expect(found!.crimson.hp).toBeLessThanOrEqual(0);
        // Bilingual princessNote for both safe & crimson
        expect(found!.princessNote.safe.ar.length).toBeGreaterThan(5);
        expect(found!.princessNote.safe.en.length).toBeGreaterThan(5);
        expect(found!.princessNote.crimson.ar.length).toBeGreaterThan(5);
        expect(found!.princessNote.crimson.en.length).toBeGreaterThan(5);

        // Soul invariance: non-soulAffecting recipes NEVER reduce soul even in crimson
        const crimOut = resolveInteractionVariant(found!, { isCrimson: true });
        if (found!.soulAffecting) {
          expect(crimOut.soulDelta).toBeLessThan(0);
        } else {
          expect(crimOut.soulDelta).toBe(0);
        }

        // Strict no-defaultPenalty stacking: crimson output equals interaction.crimson verbatim!
        expect(crimOut.hpDelta).toBe(found!.crimson.hp);
        expect(crimOut.manaDelta).toBe(found!.crimson.mana);
        expect(crimOut.fatigueSpike).toBe(found!.crimson.fatigue);
        expect(crimOut.sanityDelta).toBe(found!.crimson.sanity);
        expect(crimOut.soulDelta).toBe(found!.crimson.soul);
        expect(crimOut.scoreDelta).toBe(found!.crimson.score);
      }
    }
    expect(seenIds.size).toBe(21);

    // Every single pair (including all 6 self-pairs A+A!) triggers through MagicSynthesisEngine
    const engineTriggered = new Set<string>();
    for (const inter of all) {
      const engine = new MagicSynthesisEngine();
      engine.processPlayerMove({
        primaryElement: inter.elements[0],
        maxMatchLength: 3,
        hasLTShape: false,
        currentMana: 100
      });
      const res = engine.processPlayerMove({
        primaryElement: inter.elements[1],
        maxMatchLength: 3,
        hasLTShape: false,
        currentMana: 100
      });
      expect(res.triggeredRules.some((r) => r.ruleId === inter.id)).toBe(true);
      expect(res.altarSlotsAfter).toEqual([null, null]);
      engineTriggered.add(inter.id);
    }
    expect(engineTriggered.size).toBe(21);
  });

  it('enforces all 4 Resource Loop Caps (water+earth x2, water+water/air x1 extra move, light+light 5-match soul x1, and knowledge once/rule/level)', () => {
    const capState = createPerLevelMagicCapState();

    // 1. int_water_earth (safe): 2 relief casts allowed, 3rd capped to 0 relief!
    const waterEarth = lookupInteraction('WATER', 'EARTH')!;
    const we1 = resolveInteractionVariant(waterEarth, { isCrimson: false, capState });
    const we2 = resolveInteractionVariant(waterEarth, { isCrimson: false, capState });
    const we3 = resolveInteractionVariant(waterEarth, { isCrimson: false, capState });
    expect(we1.fatigueSpike).toBe(-2);
    expect(we1.hpDelta).toBe(3);
    expect(we2.fatigueSpike).toBe(-2);
    expect(we3.cappedByResourceLimit).toBe(true);
    expect(we3.fatigueSpike).toBe(0);
    expect(we3.hpDelta).toBe(0);
    expect(we3.manaDelta).toBe(0);
    expect(we3.sanityDelta).toBe(0);

    // Crimson water+earth costs HP (-8) — never free healing
    const weCrim = resolveInteractionVariant(waterEarth, { isCrimson: true, capState });
    expect(weCrim.hpDelta).toBe(-8);
    expect(weCrim.manaDelta).toBe(24);

    // 2. int_water_water (safe): extra move at most once per level
    const waterWater = lookupInteraction('WATER', 'WATER')!;
    const ww1 = resolveInteractionVariant(waterWater, { isCrimson: false, capState });
    const ww2 = resolveInteractionVariant(waterWater, { isCrimson: false, capState });
    expect(ww1.extraMoves).toBe(1);
    expect(ww2.extraMoves).toBe(0);
    expect(ww2.cappedByResourceLimit).toBe(true);

    // 3. int_light_light (safe): soul:+2 ONLY on 5-match and at most once per level!
    const lightLight = lookupInteraction('LIGHT', 'LIGHT')!;
    const ll3Match = resolveInteractionVariant(lightLight, {
      isCrimson: false,
      maxMatchLength: 3,
      capState
    });
    expect(ll3Match.soulDelta).toBe(0);
    expect(ll3Match.fiveMatchSoulBonusApplied).toBe(false);

    const ll5First = resolveInteractionVariant(lightLight, {
      isCrimson: false,
      maxMatchLength: 5,
      capState
    });
    expect(ll5First.soulDelta).toBe(2);
    expect(ll5First.fiveMatchSoulBonusApplied).toBe(true);

    const ll5Second = resolveInteractionVariant(lightLight, {
      isCrimson: false,
      maxMatchLength: 5,
      capState
    });
    expect(ll5Second.soulDelta).toBe(0);
    expect(ll5Second.fiveMatchSoulBonusApplied).toBe(false);
    expect(ll5Second.cappedByResourceLimit).toBe(true);

    // 4. Knowledge farming cap: rewardedSpellKnowledgeKeys blocks repeat knowledge in same level!
    const knowledgeKeys = new Set<string>();
    const waterLight = lookupInteraction('WATER', 'LIGHT')!;
    const kFirst = resolveInteractionVariant(waterLight, {
      isCrimson: false,
      levelId: 'w2_l1',
      rewardedSpellKnowledgeKeys: knowledgeKeys
    });
    const kRepeatSameLevel = resolveInteractionVariant(waterLight, {
      isCrimson: false,
      levelId: 'w2_l1',
      rewardedSpellKnowledgeKeys: knowledgeKeys
    });
    const kDifferentLevel = resolveInteractionVariant(waterLight, {
      isCrimson: false,
      levelId: 'w2_l2',
      rewardedSpellKnowledgeKeys: knowledgeKeys
    });
    expect(kFirst.knowledgeDelta).toBe(2);
    expect(kRepeatSameLevel.knowledgeDelta).toBe(0);
    expect(kRepeatSameLevel.knowledgeBlockedByLevelCap).toBe(true);
    expect(kDifferentLevel.knowledgeDelta).toBe(2);
  });

  it('propagates Crimson Overload through 2-Rune Altar, hides crimsonTitle until triggered, and guards w3_l1..l2 against hidden corrupted tiles', () => {
    // Altar corruption propagation: corrupted FIRE in slot 0 + clean WATER in slot 1 -> Crimson Overload!
    const engine = new MagicSynthesisEngine();
    engine.processPlayerMove({
      primaryElement: 'FIRE',
      involvesCorrupted: true,
      maxMatchLength: 3,
      hasLTShape: false,
      currentMana: 100
    });
    expect(engine.getAltarSlots()[0]).toEqual({ element: 'FIRE', corrupted: true });

    const cast = engine.processPlayerMove({
      primaryElement: 'WATER',
      involvesCorrupted: false,
      maxMatchLength: 3,
      hasLTShape: false,
      currentMana: 100
    });
    expect(cast.crimsonOverloadCast).toBe(true);
    expect(cast.triggeredRules[0].ruleId).toBe('int_fire_water');
    expect(cast.triggeredRules[0].mode).toBe('crimson');
    expect(cast.totalHpDelta).toBe(-10);
    expect(cast.totalSoulDelta).toBe(0); // int_fire_water is NOT soulAffecting!

    // SpellLog hides crimsonTitle ("False Light") until crimson mode is actually cast
    const spellLog = new SpellLogSystem();
    const safeEclipse = spellLog.recordAttempt('int_light_shadow', 'LIGHT+SHADOW', 'safe', 1000, {
      mode: 'safe'
    });
    expect(safeEclipse.entry.crimsonDiscovered).toBe(false);
    expect(safeEclipse.entry.modesUsed).toEqual(['safe']);

    const crimEclipse = spellLog.recordAttempt(
      'int_light_shadow',
      'LIGHT+SHADOW',
      'crimson_overload',
      2000,
      { mode: 'crimson' }
    );
    expect(crimEclipse.entry.crimsonDiscovered).toBe(true);
    expect(crimEclipse.entry.modesUsed).toEqual(['safe', 'crimson']);
    expect(spellLog.getDiscoveredCount()).toBe(1);

    // w3_l1 / w3_l2 guard: corrupted tiles NEVER spawn hidden under sand or lock!
    const spawner = new WeightedSpawner({
      seed: 12345,
      levelId: 'w3_l1',
      corruptedSpawnWeight: 0.45
    });
    const board = new BoardModel(spawner, {
      levelId: 'w3_l1',
      rows: 8,
      cols: 8,
      obstacles: [
        { type: 'lock', cells: [[2, 2], [2, 3], [2, 4], [2, 5]] },
        { type: 'sand', cells: [[5, 1], [5, 2], [5, 3], [5, 4]] }
      ]
    });
    expect(board.isCorruptedHiddenGuardActive()).toBe(true);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board.grid[r][c];
        if (cell.obstacle === 'sand' || cell.obstacle === 'lock') {
          expect(cell.piece?.corrupted).toBe(false);
        }
      }
    }

    // Betraying hint targets involvesCorrupted when sanity < 30
    const juice = new JuiceController();
    const moves = [
      {
        from: { row: 0, col: 0 },
        to: { row: 0, col: 1 },
        priority: 70,
        elements: ['LIGHT' as ElementType],
        involvesCorrupted: false,
        isSpecialCombo: false
      },
      {
        from: { row: 3, col: 3 },
        to: { row: 3, col: 4 },
        priority: 30,
        elements: ['WATER' as ElementType],
        involvesCorrupted: true,
        isSpecialCombo: false
      }
    ];
    expect(juice.selectHintMove(moves, 60)?.isBetrayingCrimsonHint).toBe(false);
    expect(juice.selectHintMove(moves, 20)?.isBetrayingCrimsonHint).toBe(true);
    expect(juice.selectHintMove(moves, 20)?.move.involvesCorrupted).toBe(true);
  });

  it('migrates valid SignedSaveEnvelope kol_save_v2_2 -> kol_save_v3_0 with 16->v2 spellLog without collisions, rejects forged v2.2 envelope, and NEVER deletes kol_save_v2_2', () => {
    const now = 1_765_000_000_000;
    const all16LegacyLog: Record<string, SpellLogEntry> = {
      rule_dawn_harmony: { ruleId: 'rule_dawn_harmony', pairKey: 'SUN_CIRCLE+LEAF_DIAMOND', outcome: 'amplify', count: 3, firstDiscoveredAt: 100, lastUsedAt: 300 },
      rule_pure_circle: { ruleId: 'rule_pure_circle', pairKey: 'SUN_CIRCLE_5', outcome: 'amplify', count: 1, firstDiscoveredAt: 100, lastUsedAt: 200 },
      rule_frost_time: { ruleId: 'rule_frost_time', pairKey: 'FROST_HEX_4', outcome: 'freeze', count: 2, firstDiscoveredAt: 100, lastUsedAt: 250 },
      rule_echo_of_dawn: { ruleId: 'rule_echo_of_dawn', pairKey: 'LEAF_DIAMOND->SUN_CIRCLE', outcome: 'sequence_bonus', count: 4, firstDiscoveredAt: 100, lastUsedAt: 400 },
      rule_fire_ice_cancel: { ruleId: 'rule_fire_ice_cancel', pairKey: 'FLAME_TRIANGLE+FROST_HEX', outcome: 'cancel', count: 1, firstDiscoveredAt: 100, lastUsedAt: 100 },
      rule_eclipse_cancel: { ruleId: 'rule_eclipse_cancel', pairKey: 'SUN_CIRCLE+SHADOW_CRESCENT', outcome: 'cancel', count: 2, firstDiscoveredAt: 100, lastUsedAt: 200 },
      rule_leaf_purify: { ruleId: 'rule_leaf_purify', pairKey: 'BLOOD_SIGIL+LEAF_DIAMOND', outcome: 'purify', count: 1, firstDiscoveredAt: 100, lastUsedAt: 100 },
      rule_curse_freeze: { ruleId: 'rule_curse_freeze', pairKey: 'FROST_HEX+BLOOD_SIGIL', outcome: 'freeze', count: 1, firstDiscoveredAt: 100, lastUsedAt: 100 },
      rule_shadow_tax: { ruleId: 'rule_shadow_tax', pairKey: 'SHADOW_CRESCENT_3', outcome: 'drain', count: 2, firstDiscoveredAt: 100, lastUsedAt: 200 },
      rule_ash_drain: { ruleId: 'rule_ash_drain', pairKey: 'FLAME_TRIANGLE+SHADOW_CRESCENT', outcome: 'drain', count: 1, firstDiscoveredAt: 100, lastUsedAt: 100 },
      rule_forgotten_frost: { ruleId: 'rule_forgotten_frost', pairKey: 'FROST_HEX+SHADOW_CRESCENT', outcome: 'freeze', count: 1, firstDiscoveredAt: 100, lastUsedAt: 100 },
      rule_forest_burn: { ruleId: 'rule_forest_burn', pairKey: 'FLAME_TRIANGLE+LEAF_DIAMOND', outcome: 'amplify', count: 1, firstDiscoveredAt: 100, lastUsedAt: 100 },
      rule_blood_basic: { ruleId: 'rule_blood_basic', pairKey: 'BLOOD_SIGIL_3', outcome: 'crimson', count: 5, firstDiscoveredAt: 100, lastUsedAt: 500 },
      rule_crimson_storm: { ruleId: 'rule_crimson_storm', pairKey: 'BLOOD_SIGIL+FLAME_TRIANGLE', outcome: 'crimson', count: 2, firstDiscoveredAt: 100, lastUsedAt: 200 },
      rule_memory_rift: { ruleId: 'rule_memory_rift', pairKey: 'BLOOD_SIGIL+SHADOW_CRESCENT', outcome: 'crimson', count: 3, firstDiscoveredAt: 150, lastUsedAt: 600 },
      rule_false_light: { ruleId: 'rule_false_light', pairKey: 'BLOOD_SIGIL+SUN_CIRCLE', outcome: 'crimson', count: 1, firstDiscoveredAt: 250, lastUsedAt: 700 }
    };

    const migratedLog = migrateLegacySpellLog(all16LegacyLog);
    // Semantic meaning preserved & zero collision!
    expect(migratedLog.int_water_light.modesUsed).toEqual(['safe']);
    expect(migratedLog.int_earth_shadow.modesUsed).toEqual(['safe']);
    expect(migratedLog.int_light_shadow.modesUsed).toEqual(['safe', 'crimson']);
    expect(migratedLog.int_light_shadow.crimsonDiscovered).toBe(true);
    expect(migratedLog.int_light_shadow.count).toBe(3); // 2 eclipse_cancel + 1 false_light
    expect(migratedLog.int_shadow_shadow.modesUsed).toEqual(['safe', 'crimson']);
    expect(migratedLog.int_shadow_shadow.count).toBe(5); // 2 shadow_tax + 3 memory_rift
    expect(migratedLog.int_fire_fire.modesUsed).toEqual(['crimson']);
    expect(migratedLog.int_fire_fire.count).toBe(2); // crimson_storm ONLY
    expect(migratedLog.legacy_crimson_strike.legacy).toBe(true);
    expect(migratedLog.legacy_crimson_strike.count).toBe(5); // blood_basic isolated!
    expect(migratedLog.legacy_echo_of_dawn.legacy).toBe(true);
    expect(migratedLog.legacy_echo_of_dawn.count).toBe(4);

    // Legacy entries do NOT inflate canonical 21-family count!
    const spellLog = new SpellLogSystem(migratedLog, false);
    expect(spellLog.getLegacyEntries()).toHaveLength(2);
    expect(spellLog.getDiscoveredCount()).toBe(12); // 16 legacy rules -> 12 unique canonical families + 2 legacy

    // Build an authentic v1.0 SignedSaveEnvelope under kol_save_v2_2
    const storage = makeStorage();
    const v2Payload = sanitizeV2SaveData(
      {
        schemaVersion: '2.2.0',
        language: 'en',
        currentWorldId: 3,
        currentLevelId: 'w3_l2',
        unlockedLevelIds: ['w1_l1', 'w2_l1', 'w3_l2'],
        rewardedLevelIds: ['w1_l3', 'w1_l4'],
        chapterChoicesMade: { w1_choice: 'w1_demand_truth' },
        consecutiveFailsByLevel: { w2_l3: 2 },
        vitals: {
          hp: 62,
          maxHp: 100,
          mana: 54,
          maxMana: 100,
          fatigue: 28,
          maxFatigue: 100,
          elixirs: 2,
          lastSessionAt: now - 3_600_000,
          maxSeenWallClockMs: now + 50_000
        },
        narrative: {
          soul: 74,
          sanity: 68,
          knowledge: 44,
          deaths: 1,
          forbiddenMerges: 2,
          mercyChoices: 1,
          leaveChoices: 0,
          motherEchoUsed: false
        },
        spellLog: all16LegacyLog,
        insightBonusClaimed: true,
        settings: { mutedSfx: false, mutedMusic: true, reducedMotion: true },
        curseTriggered: true,
        bloodDebugEnabled: false
      },
      now
    );
    const validV2Raw = JSON.stringify({
      v: 1,
      payload: v2Payload,
      sig: computeSaveIntegritySig(v2Payload)
    });
    storage.setItem(LEGACY_SAVE_STORAGE_KEY, validV2Raw);

    const saveSystem = new SaveSystem(storage);
    expect(saveSystem.hasExistingSave()).toBe(true);

    const loaded = saveSystem.load(now);
    expect(loaded.schemaVersion).toBe('3.0.0');
    expect(loaded.language).toBe('en');
    expect(loaded.currentWorldId).toBe(3);
    expect(loaded.currentLevelId).toBe('w3_l2');
    expect(loaded.rewardedLevelIds).toEqual(['w1_l3', 'w1_l4']);
    expect(loaded.chapterChoicesMade).toEqual({ w1_choice: 'w1_demand_truth' });
    expect(loaded.vitals.maxSeenWallClockMs).toBe(now + 50_000);
    expect(loaded.spellLog.int_water_light).toBeDefined();
    expect(loaded.spellLog.legacy_echo_of_dawn.legacy).toBe(true);

    // kol_save_v3_0 was written AND kol_save_v2_2 remains strictly untouched (read-only)!
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    expect(storage.getItem(LEGACY_SAVE_STORAGE_KEY)).toBe(validV2Raw);

    // Even reset() must NEVER delete kol_save_v2_2!
    saveSystem.reset(now + 1000);
    expect(storage.getItem(LEGACY_SAVE_STORAGE_KEY)).toBe(validV2Raw);

    // Forged / tampered kol_save_v2_2 SignedSaveEnvelope MUST be rejected without migrating!
    const forgedStorage = makeStorage();
    const tamperedV2Raw = validV2Raw.replace('"knowledge":44', '"knowledge":99');
    forgedStorage.setItem(LEGACY_SAVE_STORAGE_KEY, tamperedV2Raw);
    const forgedLoader = new SaveSystem(forgedStorage);
    const rejected = forgedLoader.load(now);
    expect(rejected.narrative.knowledge).toBe(0);
    expect(rejected.currentWorldId).toBe(1);
    expect(rejected.language).toBe('ar');
    expect(forgedStorage.getItem(LEGACY_SAVE_STORAGE_KEY)).toBe(tamperedV2Raw);
  });
});
