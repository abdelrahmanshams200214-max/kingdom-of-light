import { describe, expect, it } from 'vitest';
import { getAllCampaignNodes, GRIMOIRE_RULES } from '../src/config/balance';
import { isDevLabEnabled } from '../src/config/runtimeFlags';
import { SaveSystem } from '../src/core/SaveSystem';
import { SpellLogSystem } from '../src/core/SpellLogSystem';
import type { StorageLike } from '../src/types/gameTypes';

const ALL_SRC_RAW = import.meta.glob('../src/**/*.{ts,json}', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

const COLLOQUIAL_ARABIC_REGEX = /بتاعتي|خلاص|قربت|لسه|مزنوق|(?<!\p{L})مش(?!\p{L})/u;
const DEBUG_STATEMENT_REGEX = /\bconsole\.log\s*\(|\bdebugger\b/;

class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
}

describe('Milestone 7 — Production Hardening, Dev Gating & QA Audit', () => {
  it('enables Dev Lab strictly in Vite dev or when ?dev=1 is present', () => {
    expect(isDevLabEnabled('?dev=1', false)).toBe(true);
    expect(isDevLabEnabled('', false)).toBe(false);
    expect(isDevLabEnabled('', true)).toBe(true);
    expect(isDevLabEnabled('?foo=bar', false)).toBe(false);
    expect(isDevLabEnabled('?dev=0', false)).toBe(false);
    expect(isDevLabEnabled('?lang=en&dev=1', false)).toBe(true);
  });

  it('guarantees zero console.log / debugger statements and zero colloquial Arabic across src/', () => {
    const entries = Object.entries(ALL_SRC_RAW);
    expect(entries.length).toBeGreaterThanOrEqual(25);

    const debugViolations: string[] = [];
    const colloquialViolations: string[] = [];

    for (const [filePath, source] of entries) {
      if (filePath.endsWith('.ts') && DEBUG_STATEMENT_REGEX.test(source)) {
        debugViolations.push(filePath);
      }
      if (COLLOQUIAL_ARABIC_REGEX.test(source)) {
        colloquialViolations.push(filePath);
      }
    }

    expect(debugViolations).toEqual([]);
    expect(colloquialViolations).toEqual([]);
  });

  it('persists and restores a complete advanced campaign state losslessly (28 stations, 21 spell families, Mother Echo, curseTriggered)', () => {
    const storage = new MemoryStorage();
    const saveSystem = new SaveSystem(storage);
    const now = 1_765_000_000_000;
    const data = saveSystem.load(now);

    const allStationIds = getAllCampaignNodes().map((n) => n.level.id);
    expect(allStationIds).toHaveLength(28);

    data.language = 'en';
    data.currentWorldId = 4;
    data.currentLevelId = 'w4_choice';
    data.unlockedLevelIds = [...allStationIds];
    data.rewardedLevelIds = ['w1_l3', 'w1_l4', 'w1_mg1', 'w2_l1', 'w4_mg1'];
    data.chapterChoicesMade = {
      w1_choice: 'w1_demand_truth',
      w2_choice: 'w2_memorize_names',
      w3_choice: 'w3_heal_guard',
      w4_choice: 'choice_throne_justice'
    };
    data.curseTriggered = true;
    data.insightBonusClaimed = true;
    data.settings = { mutedSfx: false, mutedMusic: true, reducedMotion: true };

    data.vitals.hp = 68;
    data.vitals.mana = 42;
    data.vitals.fatigue = 37;
    data.vitals.elixirs = 1;
    data.vitals.lastSessionAt = now;

    data.narrative.soul = 18;
    data.narrative.sanity = 62;
    data.narrative.knowledge = 89;
    data.narrative.deaths = 4;
    data.narrative.forbiddenMerges = 2;
    data.narrative.mercyChoices = 5;
    data.narrative.leaveChoices = 0;
    data.narrative.motherEchoUsed = true;

    const spellLog = new SpellLogSystem(data.spellLog, false);
    for (const rule of GRIMOIRE_RULES) {
      spellLog.recordAttempt(rule.ruleId, rule.formula.join('+'), 'amplify', now);
      spellLog.recordAttempt(rule.ruleId, rule.formula.join('+'), 'amplify', now + 1000);
    }

    saveSystem.save(data);

    // Reload from fresh SaveSystem instance reading same storage
    const restored = new SaveSystem(storage).load(now + 5000);

    expect(restored.language).toBe('en');
    expect(restored.currentWorldId).toBe(4);
    expect(restored.currentLevelId).toBe('w4_choice');
    expect(restored.unlockedLevelIds).toEqual(allStationIds);
    expect(restored.rewardedLevelIds).toEqual(data.rewardedLevelIds);
    expect(restored.chapterChoicesMade).toEqual(data.chapterChoicesMade);
    expect(restored.curseTriggered).toBe(true);
    expect(restored.insightBonusClaimed).toBe(true);
    expect(restored.settings).toEqual({ mutedSfx: false, mutedMusic: true, reducedMotion: true });
    expect(restored.vitals).toEqual(data.vitals);
    expect(restored.narrative).toEqual(data.narrative);
    expect(Object.keys(restored.spellLog)).toHaveLength(21);
    expect(restored.spellLog[GRIMOIRE_RULES[0].ruleId].count).toBe(2);
  });
});
