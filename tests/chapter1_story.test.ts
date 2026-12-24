import { describe, expect, it } from 'vitest';
import { createDefaultNarrative, SAVE_STORAGE_KEY, WORLDS } from '../src/config/balance';
import { SaveSystem } from '../src/core/SaveSystem';
import { StorySystem } from '../src/core/StorySystem';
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

describe('Chapter 1 Story Arc, Save Migration, Anti-Farm & Portrait Cracks', () => {
  it('safely migrates legacy saves missing rewardedLevelIds and chapterChoicesMade', () => {
    const storage = createMockStorage();
    const saveSys = new SaveSystem(storage);

    // Simulate a Milestone 1-3 save payload lacking the new Milestone 4 fields
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: '2.2.0',
        language: 'ar',
        currentWorldId: 1,
        currentLevelId: 'w1_l3',
        unlockedLevelIds: ['w1_l1', 'w1_l2', 'w1_l3'],
        consecutiveFailsByLevel: { w1_l3: 1 },
        vitals: { hp: 85, maxHp: 100, mana: 70, maxMana: 100, fatigue: 15, maxFatigue: 100, elixirs: 3, lastSessionAt: 1000 },
        narrative: { soul: 90, sanity: 88, knowledge: 6, deaths: 0, forbiddenMerges: 0, mercyChoices: 0, leaveChoices: 0, motherEchoUsed: false },
        spellLog: {},
        insightBonusClaimed: false,
        settings: { mutedSfx: false, mutedMusic: false, reducedMotion: false },
        curseTriggered: false,
        bloodDebugEnabled: false
      })
    );

    const loaded = saveSys.load(2000);
    expect(loaded.rewardedLevelIds).toEqual([]);
    expect(loaded.chapterChoicesMade).toEqual({});
    expect(loaded.currentLevelId).toBe('w1_l3');
    expect(loaded.narrative.knowledge).toBe(6);
  });

  it('prevents farming level knowledgeReward when beating w1_l3 multiple times', () => {
    const story = new StorySystem(createDefaultNarrative());
    const rewardedLevelIds: string[] = [];

    // First victory on w1_l3 awards +6 knowledge
    const first = story.awardLevelKnowledgeOnce('w1_l3', 6, rewardedLevelIds);
    expect(first).toBe(6);
    expect(story.getState().knowledge).toBe(6);
    expect(rewardedLevelIds).toEqual(['w1_l3']);

    // Second victory on w1_l3 awards 0 (anti-farm!)
    const second = story.awardLevelKnowledgeOnce('w1_l3', 6, rewardedLevelIds);
    expect(second).toBe(0);
    expect(story.getState().knowledge).toBe(6);
    expect(rewardedLevelIds).toEqual(['w1_l3']);

    // First victory on w1_l4 awards +2 -> Chapter 1 mandatory Match-3 total = 8
    const third = story.awardLevelKnowledgeOnce('w1_l4', 2, rewardedLevelIds);
    expect(third).toBe(2);
    expect(story.getState().knowledge).toBe(8);
    expect(rewardedLevelIds).toEqual(['w1_l3', 'w1_l4']);
  });

  it('applies w1_choice options cleanly and prevents duplicating counters on repeat confirmation', () => {
    const w1Choice = WORLDS[0].levels.find((l) => l.id === 'w1_choice');
    expect(w1Choice?.choices).toHaveLength(2);
    const demandTruth = w1Choice!.choices!.find((c) => c.id === 'w1_demand_truth')!;
    const hideEyes = w1Choice!.choices!.find((c) => c.id === 'w1_hide_eyes')!;

    // Path A: w1_demand_truth -> mercyChoices +1, knowledge +6
    const storyA = new StorySystem(createDefaultNarrative());
    const choicesA: Record<string, string> = {};
    const r1 = storyA.applyChoiceOption(demandTruth, 'w1_choice', choicesA, w1Choice!.choices);
    expect(r1.applied).toBe(true);
    expect(storyA.getState().mercyChoices).toBe(1);
    expect(storyA.getState().knowledge).toBe(6);
    expect(choicesA.w1_choice).toBe('w1_demand_truth');

    // Re-selecting the SAME option must NOT double-apply!
    const r1Repeat = storyA.applyChoiceOption(demandTruth, 'w1_choice', choicesA, w1Choice!.choices);
    expect(r1Repeat.applied).toBe(false);
    expect(storyA.getState().mercyChoices).toBe(1);
    expect(storyA.getState().knowledge).toBe(6);

    // Switching explicitly to the alternate choice reverses prior effect before applying new one
    const rSwitch = storyA.applyChoiceOption(hideEyes, 'w1_choice', choicesA, w1Choice!.choices);
    expect(rSwitch.applied).toBe(true);
    expect(rSwitch.changedFromPrevious).toBe(true);
    expect(storyA.getState().mercyChoices).toBe(0);
    expect(storyA.getState().knowledge).toBe(0);
    expect(storyA.getState().leaveChoices).toBe(1);
    expect(choicesA.w1_choice).toBe('w1_hide_eyes');

    // Path B fresh check: w1_hide_eyes -> leaveChoices +1, sanity +5 (from sanity 80 -> 85)
    const storyB = new StorySystem({ ...createDefaultNarrative(), sanity: 80 });
    const choicesB: Record<string, string> = {};
    storyB.applyChoiceOption(hideEyes, 'w1_choice', choicesB, w1Choice!.choices);
    expect(storyB.getState().leaveChoices).toBe(1);
    expect(storyB.getState().sanity).toBe(85);
  });

  it('computes portrait crack levels 0 / 1 / 2 / 3 strictly from soul and deaths thresholds', () => {
    const story = new StorySystem();

    // Level 0: soul > 70 && deaths < 3
    expect(story.getPortraitCrackLevel({ soul: 100, deaths: 0 })).toBe(0);
    expect(story.getPortraitCrackLevel({ soul: 71, deaths: 2 })).toBe(0);

    // Level 1: soul <= 70 || deaths >= 3
    expect(story.getPortraitCrackLevel({ soul: 70, deaths: 0 })).toBe(1);
    expect(story.getPortraitCrackLevel({ soul: 95, deaths: 3 })).toBe(1);

    // Level 2: soul <= 45 || deaths >= 6
    expect(story.getPortraitCrackLevel({ soul: 45, deaths: 0 })).toBe(2);
    expect(story.getPortraitCrackLevel({ soul: 90, deaths: 6 })).toBe(2);

    // Level 3: soul <= 20 || deaths >= 9
    expect(story.getPortraitCrackLevel({ soul: 20, deaths: 0 })).toBe(3);
    expect(story.getPortraitCrackLevel({ soul: 90, deaths: 9 })).toBe(3);
  });
});
