import { describe, expect, it } from 'vitest';
import {
  createDefaultSaveData,
  findCampaignNode,
  LEGACY_SAVE_STORAGE_KEY,
  STORY_DIALOGUES
} from '../src/config/balance';
import { decideBackAction } from '../src/core/BackButtonHandler';
import {
  computeSaveIntegritySig,
  sanitizeV2SaveData,
  SaveSystem
} from '../src/core/SaveSystem';
import { CompanionSystem } from '../src/core/world/CompanionSystem';
import { ConsequenceScheduler } from '../src/core/world/ConsequenceScheduler';
import { DecisionLedger } from '../src/core/world/DecisionLedger';
import { WorldStateSystem } from '../src/core/world/WorldStateSystem';
import {
  evaluateStoryChoiceOptions,
  resolveStoryChoiceKeyEvent
} from '../src/ui/StoryChoiceOverlay';
import type { StorageLike } from '../src/types/gameTypes';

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

describe('V2-D: Chapter 3 Astral Vertical Slice, CompanionSystem, Map Hall & w3_temporary_decree', () => {
  it('activates only Salma (WATER+LIGHT) & Siraj (EARTH+AIR) in slice, persists safely, and gates REPAIRING_CURRENT transparently without free energy', () => {
    const sliceCompanions = CompanionSystem.getSliceActiveCompanions();
    expect(sliceCompanions.map((c) => c.id)).toEqual(['salma', 'siraj']);
    expect(sliceCompanions[0].affinities).toEqual(['WATER', 'LIGHT']);
    expect(sliceCompanions[1].affinities).toEqual(['EARTH', 'AIR']);

    const storage = makeStorage();
    const saveSys = new SaveSystem(storage);
    const save = createDefaultSaveData(1_765_000_000_000);

    // Sanitizes out unknown / non-slice companions when restrictToSlice = true
    const cleaned = CompanionSystem.setActiveCompanions(
      save.worldState,
      ['siraj', 'iyas', 'unknown_npc', 'salma', 'salma'],
      true
    );
    expect(cleaned).toEqual(['salma', 'siraj']);
    expect(CompanionSystem.hasBothSliceCompanions(save.worldState)).toBe(true);
    expect(CompanionSystem.getW3SoloFallbackMovesTarget(8, save.worldState)).toBe(8);

    // Persist & reload through SaveSystem
    expect(saveSys.save(save)).toBe(true);
    const reloaded = saveSys.load(1_765_000_001_000);
    expect(reloaded.worldState.companionsPresent).toEqual(['salma', 'siraj']);

    // REPAIRING_CURRENT is unavailable until energy_ledger_verified is set
    expect(
      CompanionSystem.isRepairingCurrentAvailable(WorldStateSystem.buildEvalContext(reloaded))
    ).toBe(false);

    // Complete w3_l2 -> permanently sets energy_ledger_verified = true!
    const tickRes = WorldStateSystem.advanceStoryTickAndProcess(reloaded, 'w3_l2');
    expect(tickRes.tickResult.advanced).toBe(true);
    expect(reloaded.worldState.facts).toContain('energy_ledger_verified');

    // Replaying w3_l2 never duplicates the fact or double-advances storyTick
    const replayRes = WorldStateSystem.advanceStoryTickAndProcess(reloaded, 'w3_l2');
    expect(replayRes.tickResult.advanced).toBe(false);
    expect(reloaded.worldState.facts.filter((f) => f === 'energy_ledger_verified')).toHaveLength(1);

    // Now REPAIRING_CURRENT is available and explicitly declares noFreeEnergy = true with Solaris & Astral nodes
    const preview = CompanionSystem.getRepairingCurrentPreview(
      WorldStateSystem.buildEvalContext(reloaded)
    );
    expect(preview.available).toBe(true);
    expect(preview.noFreeEnergy).toBe(true);
    expect(preview.affectedNodes.map((n) => n.regionId).sort()).toEqual(['astral', 'solaris']);

    // Removing one companion disables REPAIRING_CURRENT and tightens w3_mg1 target to soloFallback (6)
    CompanionSystem.toggleSliceCompanion(reloaded.worldState, 'siraj');
    expect(reloaded.worldState.companionsPresent).toEqual(['salma']);
    expect(
      CompanionSystem.isRepairingCurrentAvailable(WorldStateSystem.buildEvalContext(reloaded))
    ).toBe(false);
    expect(CompanionSystem.getW3SoloFallbackMovesTarget(8, reloaded.worldState)).toBe(6);
  });

  it('verifies Map Hall 6-voice dialogue, ConditionEvaluator option locks, and keyboard guards (1..4 / Enter / Ctrl-Alt-Meta)', () => {
    const mapHall = STORY_DIALOGUES.w3_map_hall;
    expect(mapHall).toBeDefined();
    expect(mapHall.lines).toHaveLength(6);

    const speakersAr = mapHall.lines.map((l) => l.speaker?.ar ?? '');
    expect(speakersAr[0]).toContain('تَيم');
    expect(speakersAr[1]).toContain('باسل');
    expect(speakersAr[2]).toContain('نَديم');
    expect(speakersAr[3]).toContain('كِنان');
    expect(speakersAr[4]).toContain('هالة');
    expect(speakersAr[5]).toContain('ليلى');
    // Key thematic beats verified
    expect(mapHall.lines[1].ar).toContain('قتلاً وسَبياً وتدميراً');
    expect(mapHall.lines[4].ar).toContain('ومن سيختارُ من يتحمّلُ النقصَ');
    expect(mapHall.lines[5].ar).toContain('فلماذا لا يبدأ الألمُ من هنا');

    const w3ChoiceLevel = findCampaignNode('w3_choice')!.level;
    expect(w3ChoiceLevel.storyTriggerBefore).toBe('w3_map_hall');
    expect(w3ChoiceLevel.choices).toHaveLength(4);
    expect(w3ChoiceLevel.choices!.map((c) => c.id)).toEqual([
      'accept_as_is',
      'reject_immediately',
      'accept_with_safeguards',
      'prepare_alternative_first'
    ]);

    // Without energy_ledger_verified -> choices 3 & 4 are locked via ConditionEvaluator
    const saveLocked = createDefaultSaveData(1_765_000_000_000);
    const evaluatedLocked = evaluateStoryChoiceOptions(
      w3ChoiceLevel.choices!,
      WorldStateSystem.buildEvalContext(saveLocked)
    );
    expect(evaluatedLocked.map((e) => e.disabled)).toEqual([false, false, true, true]);
    expect(evaluatedLocked[2].lockedReason?.ar).toContain('w3_l2');
    expect(evaluatedLocked[3].lockedReason?.en).toContain('w3_l2');

    // Keyboard guard: Ctrl / Alt / Meta modifiers MUST be ignored completely
    expect(
      resolveStoryChoiceKeyEvent({ key: '1', ctrlKey: true }, evaluatedLocked, 0)
    ).toEqual({ action: 'ignore' });
    expect(
      resolveStoryChoiceKeyEvent({ key: '2', altKey: true }, evaluatedLocked, 0)
    ).toEqual({ action: 'ignore' });
    expect(
      resolveStoryChoiceKeyEvent({ key: '1', metaKey: true }, evaluatedLocked, 0)
    ).toEqual({ action: 'ignore' });

    // Pressing 3 or 4 on locked options MUST NOT select — returns locked_feedback!
    const key3Locked = resolveStoryChoiceKeyEvent({ key: '3' }, evaluatedLocked, 0);
    expect(key3Locked.action).toBe('locked_feedback');
    const key4Locked = resolveStoryChoiceKeyEvent({ key: '4' }, evaluatedLocked, 0);
    expect(key4Locked.action).toBe('locked_feedback');

    // Pressing Enter or Space while focused on a disabled option MUST NOT select — returns locked_feedback!
    expect(resolveStoryChoiceKeyEvent({ key: 'Enter' }, evaluatedLocked, 2).action).toBe(
      'locked_feedback'
    );
    expect(resolveStoryChoiceKeyEvent({ key: ' ' }, evaluatedLocked, 3).action).toBe(
      'locked_feedback'
    );

    // Pressing 1 or 2 cleanly selects unlocked option
    const key1 = resolveStoryChoiceKeyEvent({ key: '1' }, evaluatedLocked, 0);
    expect(key1.action).toBe('select');
    if (key1.action === 'select') {
      expect(key1.option.id).toBe('accept_as_is');
    }

    // With energy_ledger_verified -> all 4 options unlock!
    WorldStateSystem.setFact(saveLocked.worldState, 'energy_ledger_verified');
    const evaluatedUnlocked = evaluateStoryChoiceOptions(
      w3ChoiceLevel.choices!,
      WorldStateSystem.buildEvalContext(saveLocked)
    );
    expect(evaluatedUnlocked.map((e) => e.disabled)).toEqual([false, false, false, false]);
    const key4Unlocked = resolveStoryChoiceKeyEvent({ key: '4' }, evaluatedUnlocked, 0);
    expect(key4Unlocked.action).toBe('select');
    if (key4Unlocked.action === 'select') {
      expect(key4Unlocked.option.id).toBe('prepare_alternative_first');
    }
  });

  it('exercises all 4 w3_temporary_decree choices (policy review at +3 tick, soloFallback extraFatigue:6, and zero duplicate consequences)', () => {
    const saveSys = new SaveSystem(makeStorage());

    // Choice 1: accept_as_is -> schedules decree_burden_escalates, fires at +3 storyTick
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      const startAstral = save.worldState.regions.astral.stability;
      const res = WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'accept_as_is',
        commitSave: (draft) => saveSys.save(draft)
      });
      expect(res.ok).toBe(true);
      expect(res.scheduledConsequenceIds).toEqual(['decree_burden_escalates']);
      expect(save.narrative.knowledge).toBe(2);
      expect(save.narrative.mercyChoices).toBe(0);
      expect(save.narrative.leaveChoices).toBe(0);

      // Re-scheduling duplicate consequence is strictly ignored
      expect(ConsequenceScheduler.schedule(save.worldState, 'decree_burden_escalates', 3, 70)).toBe(false);

      WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l1');
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l2');
      const t3 = WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l3');
      expect(t3.consequenceReport.executedIds).toContain('decree_burden_escalates');
      expect(save.worldState.facts).toContain('astral_unrest_escalated');
      expect(save.worldState.regions.astral.stability).toBe(startAstral - 15);
    }

    // Choice 2: reject_immediately -> schedules solaris_service_disrupted, fires at +2 storyTick
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      const startSolaris = save.worldState.regions.solaris.stability;
      const res = WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'reject_immediately',
        commitSave: (draft) => saveSys.save(draft)
      });
      expect(res.ok).toBe(true);
      expect(res.scheduledConsequenceIds).toEqual(['solaris_service_disrupted']);
      expect(save.narrative.knowledge).toBe(3);

      WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l1');
      const t2 = WorldStateSystem.advanceStoryTickAndProcess(save, 'w4_l2');
      expect(t2.consequenceReport.executedIds).toContain('solaris_service_disrupted');
      expect(save.worldState.facts).toContain('solaris_outage_logged');
      expect(save.worldState.regions.solaris.stability).toBe(startSolaris - 12);
      expect(save.narrative.sanity).toBe(97);
    }

    // Choice 3: accept_with_safeguards -> does NOT set temporary_policy_reviewed early; sets it at +3 storyTick!
    {
      const save = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l2'); // sets energy_ledger_verified + tick=1
      const res = WorldStateSystem.applyDecisionAtomically({
        saveData: save,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'accept_with_safeguards',
        commitSave: (draft) => saveSys.save(draft)
      });
      expect(res.ok).toBe(true);
      expect(res.createdPolicyId).toBe('regional_energy_transition');
      expect(save.worldState.facts).toContain('temporary_policy_pending_review');
      expect(save.worldState.facts).not.toContain('temporary_policy_reviewed');
      expect(save.worldState.activePolicies[0].reviewStoryTick).toBe(4); // 1 + 3
      expect(save.worldState.activePolicies[0].sunsetStoryTick).toBe(7); // 1 + 6
      expect(save.worldState.activePolicies[0].autoRenew).toBe(false);

      // Tick +2 (tick=3): STILL not reviewed!
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l3');
      WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l4');
      expect(save.worldState.facts).not.toContain('temporary_policy_reviewed');

      // Tick +3 (tick=4): review_regional_energy_policy fires!
      const tReview = WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l5');
      expect(tReview.consequenceReport.executedIds).toContain('review_regional_energy_policy');
      expect(save.worldState.facts).toContain('temporary_policy_reviewed');
      expect(save.worldState.activePolicies[0].status).toBe('under_review');
    }

    // Choice 4: prepare_alternative_first -> soloFallback adds +6 fatigue without salma+siraj, 0 extra with both!
    {
      const saveSolo = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.setFact(saveSolo.worldState, 'energy_ledger_verified');
      CompanionSystem.setActiveCompanions(saveSolo.worldState, ['salma'], true); // siraj absent -> soloFallback!
      saveSolo.vitals.fatigue = 20;

      const soloRes = WorldStateSystem.applyDecisionAtomically({
        saveData: saveSolo,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'prepare_alternative_first',
        commitSave: (draft) => saveSys.save(draft)
      });
      expect(soloRes.ok).toBe(true);
      expect(soloRes.soloFallbackApplied).toBe(true);
      expect(soloRes.extraFatigueApplied).toBe(6);
      expect(saveSolo.vitals.fatigue).toBe(26);
      expect(soloRes.scheduledConsequenceIds).toEqual(['transition_delay_strain']);

      // Consequence executes at +2 storyTick
      WorldStateSystem.advanceStoryTickAndProcess(saveSolo, 'w4_l1');
      const t2 = WorldStateSystem.advanceStoryTickAndProcess(saveSolo, 'w4_l2');
      expect(t2.consequenceReport.executedIds).toContain('transition_delay_strain');
      expect(saveSolo.worldState.facts).toContain('shared_rationing_endured');

      // With BOTH Salma & Siraj -> 0 extra fatigue!
      const saveDuo = createDefaultSaveData(1_765_000_000_000);
      WorldStateSystem.setFact(saveDuo.worldState, 'energy_ledger_verified');
      CompanionSystem.setActiveCompanions(saveDuo.worldState, ['salma', 'siraj'], true);
      saveDuo.vitals.fatigue = 20;

      const duoRes = WorldStateSystem.applyDecisionAtomically({
        saveData: saveDuo,
        decisionOrLevelId: 'w3_choice',
        choiceId: 'prepare_alternative_first',
        commitSave: (draft) => saveSys.save(draft)
      });
      expect(duoRes.ok).toBe(true);
      expect(duoRes.soloFallbackApplied).toBe(false);
      expect(duoRes.extraFatigueApplied).toBe(0);
      expect(saveDuo.vitals.fatigue).toBe(20);
    }
  });

  it('preserves v1.0 legacy w3_heal_guard/w3_pass_silently in DecisionLedger and unwinds Map Hall & Companion Picker via BackButtonHandler cleanly', () => {
    // 1. Legacy v1.0 w3_pass_silently save migrates cleanly to w3_temporary_decree (legacyRecord: true)
    const now = 1_765_000_000_000;
    const storage = makeStorage();
    const v2Payload = sanitizeV2SaveData(
      {
        schemaVersion: '2.2.0',
        chapterChoicesMade: { w3_choice: 'w3_pass_silently' },
        vitals: { hp: 80, maxHp: 100, mana: 80, maxMana: 100, fatigue: 10, maxFatigue: 100, elixirs: 3, lastSessionAt: now }
      },
      now
    );
    storage.setItem(
      LEGACY_SAVE_STORAGE_KEY,
      JSON.stringify({ v: 1, payload: v2Payload, sig: computeSaveIntegritySig(v2Payload) })
    );
    const migrated = new SaveSystem(storage).load(now);
    const ledger = new DecisionLedger(migrated.decisionLedger);
    expect(ledger.getChoiceId('w3_choice')).toBe('w3_pass_silently');
    expect(ledger.isLegacyRecord('w3_temporary_decree')).toBe(true);
    expect(ledger.canReverseInDevLab('w3_choice').allowed).toBe(false);

    // 2. BackButtonHandler: Map Hall / unsubmitted choice returns directly to WorldMapScene without half-recorded decision
    const mapHallBack = decideBackAction(
      {
        activeScene: 'Match3Scene',
        hasOpenModal: true,
        isPaused: false,
        isMapHallOrChoiceActive: true
      },
      { lastTitleBackPressMs: 0 },
      1000
    );
    expect(mapHallBack.action).toBe('go_world_map');

    // Companion Picker modal inside WorldMapScene closes cleanly on Back
    const pickerBack = decideBackAction(
      {
        activeScene: 'WorldMapScene',
        hasOpenModal: true,
        isPaused: false
      },
      { lastTitleBackPressMs: 0 },
      1000
    );
    expect(pickerBack.action).toBe('close_modal');
  });
});
