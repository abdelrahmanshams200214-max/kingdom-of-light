import { describe, expect, it } from 'vitest';
import {
  createDefaultSaveData,
  findCampaignNode,
  STORY_DIALOGUES
} from '../src/config/balance';
import { SaveSystem } from '../src/core/SaveSystem';
import { CompanionSystem, MAX_ACTIVE_COMPANIONS } from '../src/core/world/CompanionSystem';
import { DiarySystem } from '../src/core/world/DiarySystem';
import {
  getV2EpilogueVariants,
  WorldStateSystem
} from '../src/core/world/WorldStateSystem';
import type { EpilogueAxis, StorageLike } from '../src/types/gameTypes';

function normalizeArabicForSpoilerGuard(text: string): string {
  return text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
}

// Same Chapter 1 spoiler guard regexes as tests/chapter1_story.test.ts plus Solaris/Astral guard
const AR_CH1_FORBIDDEN_REGEX =
  /(^|[^\p{L}])(?:(?:[وفبلك])?(?:ابنتي|أروى|أمي|والدتي)|(?:[وفبلك])?الأم|الزائف)(?=$|[^\p{L}])/u;
const EN_CH1_FORBIDDEN_REGEX = /\b(daughter|arwa|mother|mom|false light)\b/i;
const AR_CH1_WORLD_SPOILER_REGEX = /(?:أروى|أسترال|سولاريس)/u;
const EN_CH1_WORLD_SPOILER_REGEX = /\b(arwa|astral|solaris)\b/i;

function makeStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (k) => (store.has(k) ? (store.get(k) ?? null) : null),
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    }
  };
}

describe('V2-E: 4-Axis Epilogues (10/10 Reachable), 3-Layer Diary, 6 Companions (Cap 2) & Ch 2-4 Lore', () => {
  it('reaches ALL 10 epilogueVariants across all 4 axes (including epi_policy_halted_shock) with ZERO conflicting variants on the same axis', () => {
    const allDefinitions = getV2EpilogueVariants();
    expect(allDefinitions).toHaveLength(10);

    const reachedIds = new Set<string>();
    const saveSys = new SaveSystem(makeStorage());

    const assertZeroAxisConflict = (items: ReturnType<typeof WorldStateSystem.buildEpilogueVariants>) => {
      const seenAxes = new Set<EpilogueAxis>();
      for (const item of items) {
        expect(seenAxes.has(item.axis), `Duplicate variant emitted on axis ${item.axis}`).toBe(false);
        seenAxes.add(item.axis);
        reachedIds.add(item.id);
      }
    };

    // Scenario 1: reviewed policy + public archive + reconciled brothers + mother truth verified
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w1_choice',
        choiceId: 'w1_demand_truth',
        commitSave: (d) => saveSys.save(d)
      });
      WorldStateSystem.applyChapterChoiceOutcomeFacts(save, 'w2_choice', 'w2_memorize_names');
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l2'); // energy_ledger_verified
      WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'accept_with_safeguards',
        commitSave: (d) => saveSys.save(d)
      });
      // Advance +3 storyTicks so review_regional_energy_policy fires -> temporary_policy_reviewed
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l1');
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l2');
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l3');
      WorldStateSystem.completeStageWithKnowledgeReward(save, 'w4_l4', 2);
      WorldStateSystem.applyChapterChoiceOutcomeFacts(save, 'w4_choice', 'choice_throne_justice');

      const variants = WorldStateSystem.buildEpilogueVariants(WorldStateSystem.buildEvalContext(save));
      assertZeroAxisConflict(variants);
      expect(variants.map((v) => v.id)).toEqual([
        'epi_policy_reviewed',
        'epi_archive_public',
        'epi_brothers_aligned',
        'epi_mother_truth_found'
      ]);
    }

    // Scenario 2: unreviewed policy (accept_as_is) + sealed archive + fractured brothers + mother truth hidden
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w1_choice',
        choiceId: 'w1_hide_eyes',
        commitSave: (d) => saveSys.save(d)
      });
      WorldStateSystem.applyChapterChoiceOutcomeFacts(save, 'w2_choice', 'w2_close_ledger');
      WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'accept_as_is',
        commitSave: (d) => saveSys.save(d)
      });
      save.narrative.knowledge = 40;
      WorldStateSystem.completeStageWithKnowledgeReward(save, 'w4_l4', 2);
      WorldStateSystem.applyChapterChoiceOutcomeFacts(save, 'w4_choice', 'choice_throne_justice');

      const variants = WorldStateSystem.buildEpilogueVariants(WorldStateSystem.buildEvalContext(save));
      assertZeroAxisConflict(variants);
      expect(variants.map((v) => v.id)).toEqual([
        'epi_policy_unreviewed',
        'epi_archive_sealed',
        'epi_brothers_fractured',
        'epi_mother_truth_hidden'
      ]);
    }

    // Scenario 3: halted shock policy (reject_immediately) + free departure
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'reject_immediately',
        commitSave: (d) => saveSys.save(d)
      });
      WorldStateSystem.applyChapterChoiceOutcomeFacts(save, 'w4_choice', 'choice_free_departure');

      const variants = WorldStateSystem.buildEpilogueVariants(WorldStateSystem.buildEvalContext(save));
      assertZeroAxisConflict(variants);
      expect(variants.map((v) => v.id)).toContain('epi_policy_halted_shock');
      expect(variants.map((v) => v.id)).toContain('epi_brothers_fractured');
    }

    // Scenario 4: alternative network prepared -> epi_alt_network + enables brothers reconciliation on throne justice
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.setFact(save.worldState, 'energy_ledger_verified');
      WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'prepare_alternative_first',
        commitSave: (d) => saveSys.save(d)
      });
      WorldStateSystem.applyChapterChoiceOutcomeFacts(save, 'w4_choice', 'choice_throne_justice');

      const variants = WorldStateSystem.buildEpilogueVariants(WorldStateSystem.buildEvalContext(save));
      assertZeroAxisConflict(variants);
      expect(variants.map((v) => v.id)).toContain('epi_alt_network');
      expect(variants.map((v) => v.id)).toContain('epi_brothers_aligned');
    }

    // ALL 10 epilogueVariants reached!
    expect(reachedIds.size).toBe(10);
    for (const def of allDefinitions) {
      expect(reachedIds.has(def.id), `Epilogue variant ${def.id} was unreachable!`).toBe(true);
    }
  });

  it('evaluates queen_arwa_sacrifice_verified STRICTLY AFTER adding w4_l4 knowledgeReward (+2): 63 + 2 = 65 succeeds while 62 + 2 = 64 fails', () => {
    const w4l4 = findCampaignNode('w4_l4')!.level;
    expect(w4l4.knowledgeReward).toBe(2);

    // Case A: knowledge starts at 63 (WITHOUT archive_disclosed_publicly) -> +2 from w4_l4 reaches 65 -> VERIFIED!
    const save63 = createDefaultSaveData(1_765_000_000_000);
    save63.narrative.knowledge = 63;
    const res63 = WorldStateSystem.completeStageWithKnowledgeReward(save63, 'w4_l4', w4l4.knowledgeReward ?? 0);
    expect(res63.knowledgeAwarded).toBe(2);
    expect(save63.narrative.knowledge).toBe(65);
    expect(save63.worldState.facts).toContain('queen_arwa_sacrifice_verified');
    const ep63 = WorldStateSystem.buildEpilogueVariants(WorldStateSystem.buildEvalContext(save63));
    expect(ep63.find((e) => e.axis === 'mother')?.id).toBe('epi_mother_truth_found');

    // Case B: knowledge starts at 62 (WITHOUT archive_disclosed_publicly) -> +2 reaches 64 (< 65) -> NOT verified!
    const save62 = createDefaultSaveData(1_765_000_000_000);
    save62.narrative.knowledge = 62;
    const res62 = WorldStateSystem.completeStageWithKnowledgeReward(save62, 'w4_l4', w4l4.knowledgeReward ?? 0);
    expect(res62.knowledgeAwarded).toBe(2);
    expect(save62.narrative.knowledge).toBe(64);
    expect(save62.worldState.facts).not.toContain('queen_arwa_sacrifice_verified');
    const ep62 = WorldStateSystem.buildEpilogueVariants(WorldStateSystem.buildEvalContext(save62));
    expect(ep62.find((e) => e.axis === 'mother')?.id).toBe('epi_mother_truth_hidden');

    // Case C: knowledge starts low (30) WITH archive_disclosed_publicly -> VERIFIED at w4_l4!
    const saveArchive = createDefaultSaveData(1_765_000_000_000);
    saveArchive.narrative.knowledge = 30;
    WorldStateSystem.applyChapterChoiceOutcomeFacts(saveArchive, 'w2_choice', 'w2_memorize_names');
    WorldStateSystem.completeStageWithKnowledgeReward(saveArchive, 'w4_l4', w4l4.knowledgeReward ?? 0);
    expect(saveArchive.worldState.facts).toContain('queen_arwa_sacrifice_verified');
  });

  it('DiarySystem renders 3 layers, preserves struck-through original margins on revision, and passes Chapter 1 spoiler guard with zero أروى/أسترال/سولاريس', () => {
    // 1. Chapter 1 states (fresh, post-w1_l3, post-w1_truth_requested, post-w1_confrontation_delayed)
    const ch1Saves = [
      createDefaultSaveData(1_765_000_000_000),
      (() => {
        const s = createDefaultSaveData(1_765_000_000_000);
        s.curseTriggered = true;
        s.worldState.facts.push('question_box_broken', 'shadow_seen');
        return s;
      })(),
      (() => {
        const s = createDefaultSaveData(1_765_000_000_000);
        s.curseTriggered = true;
        s.worldState.facts.push('question_box_broken', 'w1_truth_requested');
        return s;
      })(),
      (() => {
        const s = createDefaultSaveData(1_765_000_000_000);
        s.curseTriggered = true;
        s.worldState.facts.push('question_box_broken', 'w1_confrontation_delayed');
        return s;
      })()
    ];

    for (const [idx, ch1Save] of ch1Saves.entries()) {
      expect(DiarySystem.getHighestChapterReached(ch1Save)).toBe(1);
      const entries = DiarySystem.buildDiaryEntries(ch1Save);
      expect(entries.length).toBeGreaterThanOrEqual(1);
      // ZERO Chapter 2-4 entries (not even locked titles!) while in Chapter 1
      expect(entries.every((e) => e.chapter === 1)).toBe(true);

      for (const entry of entries) {
        const arTexts = [
          entry.title.ar,
          entry.saw.ar,
          entry.originalThinks.ar,
          entry.currentThinks.ar,
          entry.feels.ar,
          ...entry.revisions.flatMap((r) => [r.datedLabel.ar, r.revisedThinks.ar, r.revisedFeels?.ar ?? ''])
        ];
        const enTexts = [
          entry.title.en,
          entry.saw.en,
          entry.originalThinks.en,
          entry.currentThinks.en,
          entry.feels.en,
          ...entry.revisions.flatMap((r) => [r.datedLabel.en, r.revisedThinks.en, r.revisedFeels?.en ?? ''])
        ];

        for (const t of arTexts) {
          const norm = normalizeArabicForSpoilerGuard(t);
          expect(
            AR_CH1_FORBIDDEN_REGEX.test(norm),
            `Ch1 Diary state #${idx} (${entry.id}) violated AR_CH1_FORBIDDEN_REGEX: "${t}"`
          ).toBe(false);
          expect(
            AR_CH1_WORLD_SPOILER_REGEX.test(norm),
            `Ch1 Diary state #${idx} (${entry.id}) leaked أروى/أسترال/سولاريس: "${t}"`
          ).toBe(false);
        }
        for (const t of enTexts) {
          expect(
            EN_CH1_FORBIDDEN_REGEX.test(t),
            `Ch1 Diary state #${idx} (${entry.id}) violated EN_CH1_FORBIDDEN_REGEX: "${t}"`
          ).toBe(false);
          expect(
            EN_CH1_WORLD_SPOILER_REGEX.test(t),
            `Ch1 Diary state #${idx} (${entry.id}) leaked Arwa/Astral/Solaris: "${t}"`
          ).toBe(false);
        }
      }
    }

    // 2. Full late-game diary verifies struck-through original margin notes preserved beside revisions
    const lateSave = createDefaultSaveData(1_765_000_000_000);
    lateSave.currentWorldId = 4;
    lateSave.unlockedLevelIds.push('w2_l1', 'w3_l1', 'w4_l1');
    lateSave.curseTriggered = true;
    lateSave.worldState.facts.push(
      'question_box_broken',
      'w1_truth_requested',
      'archive_disclosed_publicly',
      'energy_ledger_verified',
      'queen_arwa_sacrifice_verified'
    );

    const lateEntries = DiarySystem.buildDiaryEntries(lateSave);
    expect(lateEntries).toHaveLength(5);

    for (const entry of lateEntries) {
      // Every entry has all 3 layers populated + preserved originalThinks distinct from revised currentThinks!
      expect(entry.saw.ar.length).toBeGreaterThan(10);
      expect(entry.saw.en.length).toBeGreaterThan(10);
      expect(entry.originalThinks.ar.length).toBeGreaterThan(10);
      expect(entry.feels.ar.length).toBeGreaterThan(10);
      expect(entry.hasRevision).toBe(true);
      expect(entry.revisions.length).toBeGreaterThanOrEqual(1);
      expect(entry.currentThinks.ar).not.toBe(entry.originalThinks.ar);
      expect(entry.currentThinks.en).not.toBe(entry.originalThinks.en);
    }
  });

  it('activates all 6 companions across Chapters 2-4 ONLY with hard cap = 2 and keeps Chapter 1 free of Companion Picker', () => {
    expect(MAX_ACTIVE_COMPANIONS).toBe(2);
    expect(CompanionSystem.getAllCompanions().map((c) => c.id)).toEqual([
      'salma',
      'siraj',
      'iyas',
      'raed',
      'layan',
      'hala'
    ]);

    // Chapter 1: strictly NO Companion Picker, NO unlocked companions, NO active companions!
    expect(CompanionSystem.isCompanionPickerAvailableForWorld(1)).toBe(false);
    expect(CompanionSystem.getUnlockedCompanionsForWorld(1)).toEqual([]);

    const save = createDefaultSaveData(1_765_000_000_000);
    save.worldState.companionsPresent = ['iyas', 'raed'];
    expect(CompanionSystem.getActiveCompanionsForWorld(save.worldState, 1)).toEqual([]);

    // Chapters 2, 3, 4: Picker available and unlocks scale cleanly up to all 6 by Chapter 4
    expect(CompanionSystem.isCompanionPickerAvailableForWorld(2)).toBe(true);
    expect(CompanionSystem.isCompanionPickerAvailableForWorld(3)).toBe(true);
    expect(CompanionSystem.isCompanionPickerAvailableForWorld(4)).toBe(true);

    expect(CompanionSystem.getUnlockedCompanionIdsForWorld(2)).toEqual(['iyas', 'raed']);
    expect(CompanionSystem.getUnlockedCompanionIdsForWorld(3)).toEqual([
      'salma',
      'siraj',
      'iyas',
      'raed',
      'hala'
    ]);
    expect(CompanionSystem.getUnlockedCompanionIdsForWorld(4)).toEqual([
      'salma',
      'siraj',
      'iyas',
      'raed',
      'layan',
      'hala'
    ]);

    // Hard cap = 2 strictly enforced during toggle AND save sanitization
    save.worldState.companionsPresent = [];
    expect(CompanionSystem.toggleCompanionForWorld(save.worldState, 'iyas', 4)).toEqual({
      active: ['iyas'],
      changed: true,
      atCap: false
    });
    expect(CompanionSystem.toggleCompanionForWorld(save.worldState, 'layan', 4)).toEqual({
      active: ['iyas', 'layan'],
      changed: true,
      atCap: false
    });
    // Attempting a 3rd active companion is rejected cleanly atCap = true
    expect(CompanionSystem.toggleCompanionForWorld(save.worldState, 'hala', 4)).toEqual({
      active: ['iyas', 'layan'],
      changed: false,
      atCap: true
    });
    expect(save.worldState.companionsPresent).toHaveLength(2);

    // Passing > 2 companions directly to sanitizeActiveCompanions / SaveSystem clamps strictly to 2!
    const clamped = CompanionSystem.sanitizeActiveCompanions(
      ['salma', 'siraj', 'iyas', 'raed', 'layan', 'hala'],
      false
    );
    expect(clamped).toHaveLength(2);

    const storage = makeStorage();
    const saveSys = new SaveSystem(storage);
    save.worldState.companionsPresent = ['iyas', 'raed', 'hala', 'layan'];
    saveSys.save(save);
    const reloaded = saveSys.load(1_765_000_005_000);
    expect(reloaded.worldState.companionsPresent).toHaveLength(2);
  });

  it('verifies Chapters 2, 3, and 4 lore continuity beats without breaking w3_map_hall', () => {
    // Chapter 2: Old Imperial Tongue origin of Solaris/Astral, Nadim+Iyas guilt, Raed vs Mays, gradual conflicting Arwa clues
    const w2Intro = STORY_DIALOGUES.w2_blood_temptation.lines.map((l) => l.ar).join(' ');
    expect(w2Intro).toContain('اللسانِ الإمبراطوريّ القديم');
    expect(w2Intro).toContain('سولاريس');
    expect(w2Intro).toContain('أسترال');
    expect(w2Intro).toContain('رائد');
    expect(w2Intro).toContain('مَيس');

    const w2Nadim = STORY_DIALOGUES.w2_brother2_encounter.lines
      .map((l) => `${l.speaker?.ar ?? ''} ${l.ar}`)
      .join(' ');
    expect(w2Nadim).toContain('إياس');
    expect(w2Nadim).toContain('نَديم');

    const w2Hint = STORY_DIALOGUES.w2_mother_record_hint.lines.map((l) => l.ar).join(' ');
    expect(w2Hint).toContain('أروى');
    expect(w2Hint).toContain('التناقض');

    // Chapter 3: austere sincere Basil + Children of Ash split + w3_map_hall intact (6 voices)
    const w3Reason = STORY_DIALOGUES.w3_brother1_reason.lines.map((l) => l.ar).join(' ');
    expect(w3Reason).toContain('أبناء الرماد');
    expect(STORY_DIALOGUES.w3_map_hall.lines).toHaveLength(6);

    // Chapter 4: King Taym 30-year Founders bridge + Kinan refusal + Arwa voluntary seal + exact 4th wall quote
    const w4King = STORY_DIALOGUES.w4_king_mirrors.lines.map((l) => l.ar).join(' ');
    expect(w4King).toContain('المؤسّسون');
    expect(w4King).toContain('ثلاثين عاماً');

    const w4Betrayal = STORY_DIALOGUES.w4_forest_betrayal_truth.lines
      .map((l) => `${l.speaker?.ar ?? ''} ${l.ar}`)
      .join(' ');
    expect(w4Betrayal).toContain('كِنان');

    const w4Mother = STORY_DIALOGUES.w4_mother_final_whisper.lines.map((l) => l.ar).join(' ');
    expect(w4Mother).toContain('طوعاً');

    const w4FourthWall = STORY_DIALOGUES.w4_fourth_wall_final.lines.map((l) => l.ar).join(' ');
    expect(w4FourthWall).toContain('هل كنتَ تحميني يا من تحرّك يدي... أم تستعملني لتصل إلى النهاية؟');
  });
});
