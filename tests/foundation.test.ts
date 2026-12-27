import { describe, expect, it } from 'vitest';
import specLevelsJson from '../specs/06_BALANCED_GAME_DATA.json';
import srcLevelsJson from '../src/data/levels.json';
import {
  createDefaultNarrative,
  createDefaultVitals,
  ELEMENTS,
  GAME_DATA,
  GRIMOIRE_RULES,
  LEGACY_GRIMOIRE_RULES,
  SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_KEY,
  SPELL_RULE_EFFECTS,
  STORY_DIALOGUES,
  WORLDS
} from '../src/config/balance';
import { I18nSystem } from '../src/core/I18nSystem';
import { PrincessVitalsSystem } from '../src/core/PrincessVitalsSystem';
import { SaveSystem } from '../src/core/SaveSystem';
import { SpellLogSystem } from '../src/core/SpellLogSystem';
import { StorySystem } from '../src/core/StorySystem';
import { normalizeElementId } from '../src/magic/ElementSystem';
import type { StorageLike } from '../src/types/gameTypes';

function createMockStorage(): StorageLike {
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

describe('levels.json data parity & integrity', () => {
  it('preserves v1.0 world/station/knowledge skeleton with v2 tactical pacing overrides', () => {
    type LevelStub = { id: string; knowledgeReward?: number };
    type WorldStub = { levels: LevelStub[] };
    const srcWorlds = (srcLevelsJson as unknown as { worlds: WorldStub[] }).worlds;
    const specWorlds = (specLevelsJson as unknown as { worlds: WorldStub[] }).worlds;

    expect(srcWorlds).toHaveLength(specWorlds.length);
    const srcIds = srcWorlds.flatMap((w) => w.levels.map((l) => l.id));
    const specIds = specWorlds.flatMap((w) => w.levels.map((l) => l.id));
    expect(srcIds).toEqual(specIds);

    const srcKnowledge = srcWorlds
      .flatMap((w) => w.levels)
      .reduce((sum, l) => sum + (l.knowledgeReward ?? 0), 0);
    const specKnowledge = specWorlds
      .flatMap((w) => w.levels)
      .reduce((sum, l) => sum + (l.knowledgeReward ?? 0), 0);
    expect(srcKnowledge).toBe(44);
    expect(srcKnowledge).toBe(specKnowledge);
    expect(srcLevelsJson.vitalDefaults.fatiguePerMove).toBe(0.62);
  });

  it('has exact 21 v2 grimoire families and 16/16 legacy parity in levels.json', () => {
    expect(GRIMOIRE_RULES).toHaveLength(21);

    const legacyIds = LEGACY_GRIMOIRE_RULES.map((r) => r.ruleId);
    const effectIds = Object.keys(SPELL_RULE_EFFECTS);

    expect(legacyIds).toHaveLength(16);
    expect(effectIds).toHaveLength(16);

    for (const id of legacyIds) {
      expect(SPELL_RULE_EFFECTS[id]).toBeDefined();
    }
    for (const id of effectIds) {
      expect(legacyIds).toContain(id);
    }
  });

  it('resolves every storyTriggerBefore and storyTriggerAfter in storyDialogues', () => {
    const dialogueKeys = new Set(Object.keys(STORY_DIALOGUES));
    const elementIds = new Set(ELEMENTS.map((e) => e.id));
    let totalLevels = 0;

    for (const world of WORLDS) {
      for (const level of world.levels) {
        totalLevels += 1;
        if (level.storyTriggerBefore) {
          expect(dialogueKeys.has(level.storyTriggerBefore)).toBe(true);
        }
        if (level.storyTriggerAfter) {
          expect(dialogueKeys.has(level.storyTriggerAfter)).toBe(true);
        }
        if (level.allowedElements) {
          for (const el of level.allowedElements) {
            expect(elementIds.has(normalizeElementId(el))).toBe(true);
          }
        }
      }
    }

    expect(totalLevels).toBe(28);
    expect(GAME_DATA.meta.resolution).toEqual({ width: 360, height: 640 });
  });
});

describe('SaveSystem', () => {
  it('saves and reloads full game state cleanly under kol_save_v3_0', () => {
    const storage = createMockStorage();
    const saveSys = new SaveSystem(storage);
    const now = 1_750_000_000_000;

    const data = saveSys.load(now);
    expect(data.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(data.language).toBe('ar');
    expect(data.vitals.hp).toBe(100);

    data.language = 'en';
    data.currentWorldId = 2;
    data.currentLevelId = 'w2_l1';
    data.curseTriggered = true;
    data.vitals.hp = 64;
    data.vitals.fatigue = 42;
    data.narrative.knowledge = 35;
    data.consecutiveFailsByLevel['w1_l4'] = 2;

    expect(saveSys.save(data)).toBe(true);
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();

    const reloaded = saveSys.load(now + 1000);
    expect(reloaded.schemaVersion).toBe('3.0.0');
    expect(reloaded.language).toBe('en');
    expect(reloaded.currentWorldId).toBe(2);
    expect(reloaded.currentLevelId).toBe('w2_l1');
    expect(reloaded.curseTriggered).toBe(true);
    expect(reloaded.vitals.hp).toBe(64);
    expect(reloaded.vitals.fatigue).toBe(42);
    expect(reloaded.narrative.knowledge).toBe(35);
    expect(reloaded.consecutiveFailsByLevel['w1_l4']).toBe(2);
  });

  it('recovers safely from corrupted JSON and clamps out-of-range values', () => {
    const storage = createMockStorage();
    const saveSys = new SaveSystem(storage);
    const now = 1_750_000_000_000;

    storage.setItem(SAVE_STORAGE_KEY, '{corrupted_json:::');
    const recovered = saveSys.load(now);
    expect(recovered.vitals.hp).toBe(100);
    expect(recovered.narrative.soul).toBe(100);
    expect(recovered.language).toBe('ar');

    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        language: 'fr',
        currentWorldId: 99,
        vitals: { hp: 500, mana: -20, fatigue: 999, elixirs: -5 },
        narrative: { soul: -10, sanity: 150, knowledge: 220, deaths: -3 }
      })
    );
    const clamped = saveSys.load(now);
    expect(clamped.language).toBe('ar');
    expect(clamped.currentWorldId).toBe(4);
    expect(clamped.vitals.hp).toBe(100);
    expect(clamped.vitals.mana).toBe(0);
    expect(clamped.vitals.fatigue).toBe(100);
    expect(clamped.vitals.elixirs).toBe(0);
    expect(clamped.narrative.soul).toBe(0);
    expect(clamped.narrative.sanity).toBe(100);
    expect(clamped.narrative.knowledge).toBe(100);
    expect(clamped.narrative.deaths).toBe(0);
  });
});

describe('I18nSystem', () => {
  it('toggles ar (RTL) <-> en (LTR) and notifies subscribers immediately', () => {
    const i18n = new I18nSystem('ar', false);
    const events: Array<{ lang: string; dir: string }> = [];
    const unsubscribe = i18n.subscribe((lang, dir) => events.push({ lang, dir }));

    expect(i18n.getLanguage()).toBe('ar');
    expect(i18n.getDirection()).toBe('rtl');
    expect(i18n.label('start')).toBe('ابدأ اللعب');

    i18n.toggleLanguage();
    expect(i18n.getLanguage()).toBe('en');
    expect(i18n.getDirection()).toBe('ltr');
    expect(i18n.label('start')).toBe('Start Game');
    expect(events).toEqual([{ lang: 'en', dir: 'ltr' }]);

    unsubscribe();
    i18n.toggleLanguage();
    expect(i18n.getLanguage()).toBe('ar');
    expect(events).toHaveLength(1);
  });
});

describe('PrincessVitalsSystem', () => {
  it('accumulates exactly 24.8 fatigue over 40 normal moves (0.62/move) while low-mana spell spikes stay harsh (+8)', () => {
    const vitals = new PrincessVitalsSystem(createDefaultVitals(1_000_000));
    for (let i = 0; i < 40; i++) {
      vitals.recordNormalMove();
    }
    expect(vitals.getState().fatigue).toBeCloseTo(24.8, 5);

    const lowManaState = createDefaultVitals(1_000_000);
    lowManaState.mana = 20;
    const lowManaVitals = new PrincessVitalsSystem(lowManaState);
    lowManaVitals.recordNormalMove(true);
    expect(lowManaVitals.getState().fatigue).toBeCloseTo(8.62, 5);
  });

  it('applies +24h offline recovery leaving partial exhaustion (fatigue 90->30, hp 35->71)', () => {
    const startMs = 1_750_000_000_000;
    const state = createDefaultVitals(startMs);
    state.fatigue = 90;
    state.hp = 35;
    state.mana = 20;

    const vitals = new PrincessVitalsSystem(state);
    const result = vitals.applyOfflineRecovery(startMs + 24 * 3_600_000);

    expect(result.deltaHours).toBe(24);
    expect(vitals.getState().fatigue).toBe(30);
    expect(vitals.getState().hp).toBe(71);
    expect(vitals.getState().mana).toBe(100);
    expect(result.isStillExhaustedNextDay).toBe(true);
  });

  it('restores short-term vitals with elixir without altering long-term soul or sanity', () => {
    const vitalsState = createDefaultVitals(1_000_000);
    vitalsState.hp = 40;
    vitalsState.mana = 20;
    vitalsState.fatigue = 60;

    const narrative = createDefaultNarrative();
    narrative.soul = 55;
    narrative.sanity = 45;

    const vitals = new PrincessVitalsSystem(vitalsState);
    const res = vitals.useElixir();

    expect(res.used).toBe(true);
    expect(vitals.getState().hp).toBe(70);
    expect(vitals.getState().mana).toBe(60);
    expect(vitals.getState().fatigue).toBe(35);
    expect(vitals.getState().elixirs).toBe(2);
    // Long-term narrative counters stay strictly untouched
    expect(narrative.soul).toBe(55);
    expect(narrative.sanity).toBe(45);
  });

  it('halves spell power multiplier when mana < 25 and separates collapse from death', () => {
    const vitalsState = createDefaultVitals(1_000_000);
    vitalsState.mana = 25;
    const vitals = new PrincessVitalsSystem(vitalsState);
    expect(vitals.getSpellPowerMultiplier()).toBe(1.0);

    vitalsState.mana = 24;
    expect(vitals.getSpellPowerMultiplier()).toBe(0.5);

    vitals.applySpellEffect({ hpDelta: -100, manaDelta: 0, fatigueSpike: 0 }, false);
    expect(vitals.isCollapsed()).toBe(true);
    vitals.recordCollapseOrLoss();
    expect(vitals.getState().fatigue).toBe(12);
    vitals.reviveForRetry();
    expect(vitals.getState().hp).toBe(40);
  });
});

describe('StorySystem', () => {
  it('triggers Mother Echo exactly once when soul hits 0, then allows permanent death on second drop', () => {
    const story = new StorySystem(createDefaultNarrative());

    const first = story.applyNarrativeDelta({ soul: -100 });
    expect(first.motherEcho.triggered).toBe(true);
    expect(first.motherEcho.restoreSoul).toBe(18);
    expect(first.motherEcho.restoreHp).toBe(40);
    expect(first.motherEcho.shouldPurifyBloodTiles).toBe(true);
    expect(story.getState().soul).toBe(18);
    expect(story.getState().motherEchoUsed).toBe(true);
    expect(first.isPermanentDeath).toBe(false);

    const second = story.applyNarrativeDelta({ soul: -18 });
    expect(second.motherEcho.triggered).toBe(false);
    expect(story.getState().soul).toBe(0);
    expect(second.isPermanentDeath).toBe(true);
    expect(story.evaluateEnding()).toBe('ending_death_silent');
  });

  it('evaluates all four endings with zero gaps', () => {
    const story = new StorySystem();

    // k=52, s=60, forb=1 -> ending_rosy_delusion
    expect(
      story.evaluateEnding({
        ...createDefaultNarrative(),
        knowledge: 52,
        sanity: 60,
        forbiddenMerges: 1
      })
    ).toBe('ending_rosy_delusion');

    // k=62, s=30, m=2, l=1 -> ending_free_departure (defaultFallback)
    expect(
      story.evaluateEnding({
        ...createDefaultNarrative(),
        knowledge: 62,
        sanity: 30,
        mercyChoices: 2,
        leaveChoices: 1
      })
    ).toBe('ending_free_departure');

    // k=89, s=70, m=3, l=0 + choice_throne_justice -> ending_sovereign_redress
    expect(
      story.evaluateEnding(
        {
          ...createDefaultNarrative(),
          knowledge: 89,
          sanity: 70,
          mercyChoices: 3,
          leaveChoices: 0
        },
        { atEndingGate: true, w4ChoiceId: 'choice_throne_justice' }
      )
    ).toBe('ending_sovereign_redress');

    // Same stats with choice_free_departure MUST NEVER crown -> ending_free_departure
    expect(
      story.evaluateEnding(
        {
          ...createDefaultNarrative(),
          knowledge: 89,
          sanity: 70,
          mercyChoices: 3,
          leaveChoices: 0
        },
        { atEndingGate: true, w4ChoiceId: 'choice_free_departure' }
      )
    ).toBe('ending_free_departure');

    // soul=0 -> ending_death_silent
    expect(
      story.evaluateEnding({
        ...createDefaultNarrative(),
        soul: 0,
        motherEchoUsed: true
      })
    ).toBe('ending_death_silent');

    // deaths >= 12 -> ending_death_silent
    expect(
      story.evaluateEnding({
        ...createDefaultNarrative(),
        deaths: 12
      })
    ).toBe('ending_death_silent');
  });

  it('selects all 8 portrait keys accurately across psychological states', () => {
    const story = new StorySystem();
    expect(story.getPortraitKey({ curseTriggered: false })).toBe('naive_happy');
    expect(story.getPortraitKey({ curseTriggered: true })).toBe('cursed_shock');
    expect(story.getPortraitKey({ curseTriggered: true, fatigue: 60 })).toBe('weary_cracked');
    expect(story.getPortraitKey({ curseTriggered: true, hp: 20 })).toBe('fading_ghost');
    expect(story.getPortraitKey({ endingId: 'ending_rosy_delusion' })).toBe('hollow_smile');
    expect(story.getPortraitKey({ endingId: 'ending_sovereign_redress' })).toBe('sovereign');
    expect(story.getPortraitKey({ endingId: 'ending_free_departure' })).toBe('free_traveler');
    expect(story.getPortraitKey({ endingId: 'ending_death_silent' })).toBe('empty');
  });
});

describe('SpellLogSystem', () => {
  it('tracks repeat counts (xN) and grants insight bonus (+15 knowledge, +5 sanity) once at 13 discoveries', () => {
    const spellLog = new SpellLogSystem();

    const first = spellLog.recordAttempt('int_fire_water', 'FIRE+WATER', 'cancel', 1000);
    expect(first.isNewDiscovery).toBe(true);
    expect(first.entry.count).toBe(1);
    expect(first.insightBonus.triggered).toBe(false);

    const repeat = spellLog.recordAttempt('int_fire_water', 'FIRE+WATER', 'cancel', 2000);
    expect(repeat.isNewDiscovery).toBe(false);
    expect(repeat.entry.count).toBe(2);
    expect(spellLog.getDiscoveredCount()).toBe(1);

    // Discover rules #2 through #12
    for (let i = 2; i <= 12; i++) {
      const r = spellLog.recordAttempt(`rule_test_${i}`, `PAIR_${i}`, 'amplify', 2000 + i);
      expect(r.insightBonus.triggered).toBe(false);
    }

    // Rule #13 triggers insight bonus exactly once (13/21 ~ 62% parity with v1.0 10/16)
    const thirteenth = spellLog.recordAttempt('rule_test_13', 'PAIR_13', 'crimson_overload', 5000);
    expect(thirteenth.uniqueDiscoveredCount).toBe(13);
    expect(thirteenth.insightBonus).toEqual({ triggered: true, knowledge: 15, sanity: 5 });
    expect(spellLog.isInsightBonusClaimed()).toBe(true);

    // Rule #14 must NOT re-trigger insight bonus
    const fourteenth = spellLog.recordAttempt('rule_test_14', 'PAIR_14', 'drain', 6000);
    expect(fourteenth.insightBonus.triggered).toBe(false);
  });
});
