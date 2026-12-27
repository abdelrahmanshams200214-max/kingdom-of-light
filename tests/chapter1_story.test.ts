import { describe, expect, it } from 'vitest';
import protectDrawRaw from '../src/minigames/ProtectDrawScene.ts?raw';
import {
  createDefaultNarrative,
  createDefaultSaveData,
  SAVE_STORAGE_KEY,
  STORY_DIALOGUES,
  WORLDS
} from '../src/config/balance';
import { SaveSystem } from '../src/core/SaveSystem';
import { StorySystem } from '../src/core/StorySystem';
import { DecisionLedger } from '../src/core/world/DecisionLedger';
import { WorldStateSystem } from '../src/core/world/WorldStateSystem';
import { getEffectiveLevelElements } from '../src/magic/ElementSystem';
import { CHAPTER1_EPILOGUE_BY_CHOICE_ID } from '../src/ui/StoryChoiceOverlay';
import type { StorageLike } from '../src/types/gameTypes';

function normalizeArabicForSpoilerGuard(text: string): string {
  return text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
}

const AR_CH1_FORBIDDEN_REGEX =
  /(^|[^\p{L}])(?:(?:[وفبلك])?(?:ابنتي|أروى|أمي|والدتي)|(?:[وفبلك])?الأم|الزائف)(?=$|[^\p{L}])/u;
const EN_CH1_FORBIDDEN_REGEX = /\b(daughter|arwa|mother|mom|false light)\b/i;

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

    // Path A: w1_demand_truth -> knowledge +6 ONLY (w1_choice does NOT alter mercyChoices/leaveChoices in V2-B)
    const storyA = new StorySystem(createDefaultNarrative());
    const choicesA: Record<string, string> = {};
    const r1 = storyA.applyChoiceOption(demandTruth, 'w1_choice', choicesA, w1Choice!.choices);
    expect(r1.applied).toBe(true);
    expect(storyA.getState().mercyChoices).toBe(0);
    expect(storyA.getState().leaveChoices).toBe(0);
    expect(storyA.getState().knowledge).toBe(6);
    expect(choicesA.w1_choice).toBe('w1_demand_truth');

    // Re-selecting the SAME option must NOT double-apply!
    const r1Repeat = storyA.applyChoiceOption(demandTruth, 'w1_choice', choicesA, w1Choice!.choices);
    expect(r1Repeat.applied).toBe(false);
    expect(storyA.getState().mercyChoices).toBe(0);
    expect(storyA.getState().knowledge).toBe(6);

    // Switching explicitly to the alternate choice reverses prior effect before applying new one
    const rSwitch = storyA.applyChoiceOption(hideEyes, 'w1_choice', choicesA, w1Choice!.choices);
    expect(rSwitch.applied).toBe(true);
    expect(rSwitch.changedFromPrevious).toBe(true);
    expect(storyA.getState().mercyChoices).toBe(0);
    expect(storyA.getState().knowledge).toBe(0);
    expect(storyA.getState().leaveChoices).toBe(0);
    expect(choicesA.w1_choice).toBe('w1_hide_eyes');

    // Path B fresh check: w1_hide_eyes -> sanity +5 ONLY (from sanity 80 -> 85, no leaveChoices change)
    const storyB = new StorySystem({ ...createDefaultNarrative(), sanity: 80 });
    const choicesB: Record<string, string> = {};
    storyB.applyChoiceOption(hideEyes, 'w1_choice', choicesB, w1Choice!.choices);
    expect(storyB.getState().leaveChoices).toBe(0);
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

  it('V2-C Spoiler Guard: strips Arabic harakat/tatweel and verifies ZERO forbidden spoiler terms across all Chapter 1 ar/en texts without false-flagging الأميرة', () => {
    // 1. Validate regex accuracy (catches harakat/tatweel/prefixes, ignores الأميرة)
    expect(AR_CH1_FORBIDDEN_REGEX.test(normalizeArabicForSpoilerGuard('الأميرة ليلى'))).toBe(false);
    expect(AR_CH1_FORBIDDEN_REGEX.test(normalizeArabicForSpoilerGuard('أَرْوَى'))).toBe(true);
    expect(AR_CH1_FORBIDDEN_REGEX.test(normalizeArabicForSpoilerGuard('وأروى'))).toBe(true);
    expect(AR_CH1_FORBIDDEN_REGEX.test(normalizeArabicForSpoilerGuard('يابـنـتـي ابـنـتـي'))).toBe(true);
    expect(AR_CH1_FORBIDDEN_REGEX.test(normalizeArabicForSpoilerGuard('بالأم'))).toBe(true);
    expect(AR_CH1_FORBIDDEN_REGEX.test(normalizeArabicForSpoilerGuard('الزّائف'))).toBe(true);
    expect(EN_CH1_FORBIDDEN_REGEX.test('my daughter')).toBe(true);
    expect(EN_CH1_FORBIDDEN_REGEX.test('Queen Arwa')).toBe(true);
    expect(EN_CH1_FORBIDDEN_REGEX.test('false light')).toBe(true);

    // 2. Collect EVERY Chapter 1 string (ar + en) across levels.json, dialogues, epilogues & ProtectDrawScene
    const ch1ArTexts: Array<{ label: string; text: string }> = [];
    const ch1EnTexts: Array<{ label: string; text: string }> = [];

    const world1 = WORLDS[0];
    ch1ArTexts.push({ label: 'world1.name.ar', text: world1.name.ar });
    ch1EnTexts.push({ label: 'world1.name.en', text: world1.name.en });

    for (const lvl of world1.levels) {
      if (lvl.storyIntroLine) {
        ch1ArTexts.push({ label: `${lvl.id}.storyIntroLine.ar`, text: lvl.storyIntroLine.ar });
        ch1EnTexts.push({ label: `${lvl.id}.storyIntroLine.en`, text: lvl.storyIntroLine.en });
      }
      if (lvl.storyWinLine) {
        ch1ArTexts.push({ label: `${lvl.id}.storyWinLine.ar`, text: lvl.storyWinLine.ar });
        ch1EnTexts.push({ label: `${lvl.id}.storyWinLine.en`, text: lvl.storyWinLine.en });
      }
      for (const ch of lvl.choices ?? []) {
        ch1ArTexts.push({ label: `${lvl.id}.${ch.id}.ar`, text: ch.label.ar });
        ch1EnTexts.push({ label: `${lvl.id}.${ch.id}.en`, text: ch.label.en });
      }
    }

    const ch1DialogueKeys = Object.keys(STORY_DIALOGUES).filter((k) => k.startsWith('w1_'));
    expect(ch1DialogueKeys).toEqual(
      expect.arrayContaining([
        'w1_intro_garden',
        'w1_brother3_gate',
        'w1_question_box_appear',
        'w1_curse_explosion',
        'w1_after_curse_board',
        'w1_quiet_before_storm',
        'w1_brother3_panic'
      ])
    );

    for (const key of ch1DialogueKeys) {
      const dlg = STORY_DIALOGUES[key];
      ch1ArTexts.push({ label: `${key}.speaker.ar`, text: dlg.speaker.ar });
      ch1EnTexts.push({ label: `${key}.speaker.en`, text: dlg.speaker.en });
      dlg.lines.forEach((line, idx) => {
        ch1ArTexts.push({ label: `${key}.lines[${idx}].ar`, text: line.ar });
        ch1EnTexts.push({ label: `${key}.lines[${idx}].en`, text: line.en });
      });
    }

    for (const [choiceId, ep] of Object.entries(CHAPTER1_EPILOGUE_BY_CHOICE_ID)) {
      ch1ArTexts.push({ label: `epilogue.${choiceId}.ar`, text: ep.ar });
      ch1EnTexts.push({ label: `epilogue.${choiceId}.en`, text: ep.en });
    }

    // Also audit ProtectDrawScene.ts source text
    ch1ArTexts.push({ label: 'ProtectDrawScene.ts', text: protectDrawRaw });
    ch1EnTexts.push({ label: 'ProtectDrawScene.ts', text: protectDrawRaw });

    for (const item of ch1ArTexts) {
      const normalized = normalizeArabicForSpoilerGuard(item.text);
      expect(
        AR_CH1_FORBIDDEN_REGEX.test(normalized),
        `Forbidden Arabic Chapter 1 spoiler term found in ${item.label}: "${item.text}"`
      ).toBe(false);
    }
    for (const item of ch1EnTexts) {
      expect(
        EN_CH1_FORBIDDEN_REGEX.test(item.text),
        `Forbidden English Chapter 1 spoiler term found in ${item.label}: "${item.text}"`
      ).toBe(false);
    }
  });

  it('V2-C Chapter 1 Cast, Exact Whisper Beneath the Stone Text, Element Schedule (Zero AIR), and breather_reward', () => {
    const curseDlg = STORY_DIALOGUES.w1_curse_explosion;
    expect(curseDlg.speaker).toEqual({
      ar: 'همسٌ من تحت البلاط',
      en: 'Whisper Beneath the Stone'
    });
    expect(curseDlg.isWhisper).toBe(true);
    expect(curseDlg.lines[0]).toEqual({
      ar: 'أخيراً... التفتتْ عينٌ واحدة. لا تصدّقي ما يلمعُ فوق الحجر... تفقّدي إلى أين ينحدر.',
      en: 'At last... one eye has looked down. Do not trust what gleams above the stone... trace where it sinks.'
    });

    // Warden Mays & Prince Kinan key narrative lines
    expect(STORY_DIALOGUES.w1_intro_garden.lines.map((l) => l.ar).join(' ')).toContain('مَيس');
    expect(STORY_DIALOGUES.w1_brother3_gate.lines.map((l) => l.ar).join(' ')).toContain(
      'ليس كلُّ من يحرسُ باباً يعرفُ ما وراءه'
    );
    expect(STORY_DIALOGUES.w1_brother3_panic.speaker.ar).toContain('الأمير كِنان');
    expect(STORY_DIALOGUES.w1_brother3_panic.lines.map((l) => l.ar).join(' ')).toContain('«لا.»');
    expect(STORY_DIALOGUES.w1_brother3_panic.lines.map((l) => l.ar).join(' ')).toContain(
      'قبل أن يُخبِرَكِ أحدٌ بما رأيتِه'
    );

    // w1_choice labels & epilogues
    const w1Choice = WORLDS[0].levels.find((l) => l.id === 'w1_choice')!;
    const hideOpt = w1Choice.choices!.find((c) => c.id === 'w1_hide_eyes')!;
    expect(hideOpt.label).toEqual({
      ar: 'سأنتظر... لستُ مستعدةً للمواجهة الآن.',
      en: 'I will wait... I am not ready to face this yet.'
    });
    expect(CHAPTER1_EPILOGUE_BY_CHOICE_ID.w1_hide_eyes.ar).toBe(
      'لم أسألهم اليوم... لكنني لم أنسَ ما رأيت.'
    );
    expect(CHAPTER1_EPILOGUE_BY_CHOICE_ID.w1_demand_truth.ar).toContain('ورقةً مختومةً');

    // Elements: strictly 4 in l1..l3,l5, 5 (+SHADOW) in l4, ZERO AIR anywhere in Chapter 1!
    for (const id of ['w1_l1', 'w1_l2', 'w1_l3', 'w1_l5']) {
      const els = getEffectiveLevelElements(id);
      expect(els).toHaveLength(4);
      expect(els).not.toContain('AIR');
    }
    const w1l4Els = getEffectiveLevelElements('w1_l4');
    expect(w1l4Els).toHaveLength(5);
    expect(w1l4Els).toContain('SHADOW');
    expect(w1l4Els).not.toContain('AIR');

    // w1_l5 stays breather_reward; w1_l3 keeps break_question_box = 3
    const w1l5 = WORLDS[0].levels.find((l) => l.id === 'w1_l5')!;
    expect(w1l5.pacingRole).toBe('breather_reward');
    expect(w1l5.storyTriggerBefore).toBe('w1_quiet_before_storm');
    const w1l3 = WORLDS[0].levels.find((l) => l.id === 'w1_l3')!;
    expect(w1l3.goals?.find((g) => g.kind === 'break_question_box')?.target).toBe(3);
  });

  it('V2-C DecisionLedger & storyTick Integration: records w1_choice facts atomically and guards storyTick against level replays', () => {
    const storage = createMockStorage();
    const saveSys = new SaveSystem(storage);
    const save = createDefaultSaveData(1_765_000_000_000);

    // Complete all 6 Chapter 1 playable stations -> storyTick advances strictly once per unique level
    for (const stageId of ['w1_l1', 'w1_l2', 'w1_l3', 'w1_l4', 'w1_l5', 'w1_mg1']) {
      const tickRes = WorldStateSystem.advanceStoryTickAndProcess(save, stageId);
      expect(tickRes.tickResult.advanced).toBe(true);
    }
    expect(save.worldState.storyTick).toBe(6);

    // Replaying already-completed stations MUST NOT increment storyTick!
    expect(WorldStateSystem.advanceStoryTickAndProcess(save, 'w1_l1').tickResult.advanced).toBe(false);
    expect(WorldStateSystem.advanceStoryTickAndProcess(save, 'w1_l3').tickResult.advanced).toBe(false);
    expect(WorldStateSystem.advanceStoryTickAndProcess(save, 'w1_mg1').tickResult.advanced).toBe(false);
    expect(save.worldState.storyTick).toBe(6);

    // Branch A: w1_demand_truth -> DecisionLedger entry + w1_truth_requested fact + knowledge +6 (0 mercy/leave)
    const resTruth = WorldStateSystem.applyDecisionAtomically({
      saveData: save,
      decisionOrLevelId: 'w1_choice',
      choiceId: 'w1_demand_truth',
      commitSave: (draft) => saveSys.save(draft)
    });
    expect(resTruth.ok).toBe(true);
    expect(save.worldState.facts).toContain('w1_truth_requested');
    expect(save.narrative.knowledge).toBe(6);
    expect(save.narrative.mercyChoices).toBe(0);
    expect(save.narrative.leaveChoices).toBe(0);
    const ledgerA = new DecisionLedger(save.decisionLedger);
    expect(ledgerA.getChoiceId('w1_choice')).toBe('w1_demand_truth');
    expect(ledgerA.getLatestEntry('w1_choice')?.storyTick).toBe(6);

    // Branch B: fresh save selecting w1_hide_eyes -> DecisionLedger entry + w1_confrontation_delayed fact + sanity +5
    const saveB = createDefaultSaveData(1_765_000_000_000);
    saveB.narrative.sanity = 80;
    const resWait = WorldStateSystem.applyDecisionAtomically({
      saveData: saveB,
      decisionOrLevelId: 'w1_choice',
      choiceId: 'w1_hide_eyes',
      commitSave: (draft) => saveSys.save(draft)
    });
    expect(resWait.ok).toBe(true);
    expect(saveB.worldState.facts).toContain('w1_confrontation_delayed');
    expect(saveB.narrative.sanity).toBe(85);
    expect(saveB.narrative.mercyChoices).toBe(0);
    expect(saveB.narrative.leaveChoices).toBe(0);
    expect(new DecisionLedger(saveB.decisionLedger).getChoiceId('w1_choice')).toBe('w1_hide_eyes');
  });
});
