import { describe, expect, it } from 'vitest';
import rawV2Core from '../src/data/v2_core.json';
import {
  checkV2BalanceParity,
  createDefaultNarrative,
  createDefaultSaveData,
  findCampaignNode,
  GAME_DATA,
  getAllCampaignNodes,
  LEGACY_SAVE_STORAGE_KEY,
  SAVE_STORAGE_KEY
} from '../src/config/balance';
import {
  computeSaveIntegritySig,
  sanitizeV2SaveData,
  SaveSystem
} from '../src/core/SaveSystem';
import { StorySystem } from '../src/core/StorySystem';
import {
  CONDITION_EVALUATOR_MAX_DEPTH,
  evaluateCondition,
  evaluateConditionTriState,
  POSITIVE_EVIDENCE_RANK,
  type ConditionEvalContext
} from '../src/core/world/ConditionEvaluator';
import {
  ConsequenceScheduler,
  MAX_CONSEQUENCE_CASCADE_DEPTH
} from '../src/core/world/ConsequenceScheduler';
import {
  DecisionLedger,
  LEVEL_ID_ALIASES,
  migrateLegacyChapterChoices,
  resolveDecisionAlias,
  resolveLevelIdFromDecisionId
} from '../src/core/world/DecisionLedger';
import {
  ALLOWED_POLICY_TRANSITIONS,
  canTransitionPolicy,
  PolicySystem
} from '../src/core/world/PolicySystem';
import {
  createDefaultWorldState,
  getV2DecisionById,
  getV2PolicyTemplatesById,
  safeClone,
  WorldStateSystem
} from '../src/core/world/WorldStateSystem';
import type {
  ConditionNode,
  ConsequenceDefinition,
  EndingId,
  PolicyStatus,
  StorageLike
} from '../src/types/gameTypes';

const WORLD_CORE_RAW = import.meta.glob('../src/core/world/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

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

describe('V2-B: WorldState, Non-Linear Evidence Evaluator, Atomic Ledger, PolicySystem & storyTick', () => {
  it('enforces zero Phaser/DOM/eval imports inside src/core/world/ and aligns levels.json overheatConfig & w1_choice', () => {
    const entries = Object.entries(WORLD_CORE_RAW);
    expect(entries).toHaveLength(7);

    for (const [filePath, src] of entries) {
      const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(codeOnly, `${filePath} must not import phaser`).not.toMatch(/from\s+['"]phaser['"]/i);
      expect(codeOnly, `${filePath} must not reference document/window`).not.toMatch(/\b(document|window)\b/);
      expect(codeOnly, `${filePath} must not use eval or dynamic Function`).not.toMatch(/\beval\s*\(|\bnew\s+Function\b/);
    }

    // overheatConfig.soulDelta unified to 0 across levels.json and v2_core.json
    expect(GAME_DATA.overheatConfig.soulDelta).toBe(0);
    expect(checkV2BalanceParity().ok).toBe(true);

    // w1_choice in levels.json no longer alters mercyChoices or leaveChoices
    const w1Choice = findCampaignNode('w1_choice')!.level;
    const demand = w1Choice.choices!.find((c) => c.id === 'w1_demand_truth')!;
    const hide = w1Choice.choices!.find((c) => c.id === 'w1_hide_eyes')!;
    expect(demand.effect).toEqual({ knowledge: 6 });
    expect(hide.effect).toEqual({ sanity: 5 });
  });

  it('evaluates all 14 ConditionEvaluator node types, non-linear evidence ranks, and strict tri-state fail-closed semantics', () => {
    const worldState = createDefaultWorldState();
    worldState.facts.push('energy_ledger_verified');
    worldState.companionsPresent.push('salma', 'siraj');
    worldState.evidence.push(
      { evidenceId: 'ev_rumor', status: 'rumor', updatedAtStoryTick: 0 },
      { evidenceId: 'ev_single', status: 'single_source', updatedAtStoryTick: 0 },
      { evidenceId: 'ev_corr', status: 'corroborated', updatedAtStoryTick: 0 },
      { evidenceId: 'ev_ver', status: 'verified', updatedAtStoryTick: 0 },
      { evidenceId: 'ev_contested', status: 'contested', updatedAtStoryTick: 0 },
      { evidenceId: 'ev_discredited', status: 'discredited', updatedAtStoryTick: 0 }
    );

    const templates = getV2PolicyTemplatesById();
    PolicySystem.activatePolicyFromTemplate(
      worldState.activePolicies,
      templates.regional_energy_transition,
      2
    );

    const ledger = new DecisionLedger();
    ledger.recordDecision({
      decisionId: 'w3_choice', // alias resolves to w3_temporary_decree!
      choiceId: 'accept_with_safeguards',
      storyTick: 2
    });

    const ctx: ConditionEvalContext = {
      worldState,
      decisionLedger: ledger.getEntries(),
      narrative: {
        ...createDefaultNarrative(),
        knowledge: 76,
        sanity: 55,
        mercyChoices: 3,
        leaveChoices: 1
      },
      spellLog: {
        int_water_earth: {
          ruleId: 'int_water_earth',
          pairKey: 'EARTH+WATER',
          outcome: 'safe',
          count: 2,
          firstDiscoveredAt: 10,
          lastUsedAt: 20
        }
      },
      levelIdAliases: LEVEL_ID_ALIASES
    };

    // 1. All positive leaf nodes
    expect(evaluateCondition({ type: 'ALWAYS' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'FACT_PRESENT', factId: 'energy_ledger_verified' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'FACT_ABSENT', factId: 'missing_fact' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'FACT_ABSENT', factId: 'energy_ledger_verified' }, ctx)).toBe(false);
    expect(
      evaluateCondition({ type: 'DECISION_CHOSEN', decisionId: 'w3_temporary_decree', choiceId: 'accept_with_safeguards' }, ctx)
    ).toBe(true);
    expect(
      evaluateCondition({ type: 'DECISION_CHOSEN', decisionId: 'w3_choice', choiceId: 'accept_with_safeguards' }, ctx)
    ).toBe(true);
    expect(
      evaluateCondition({ type: 'POLICY_STATUS', policyId: 'regional_energy_transition', status: 'active' }, ctx)
    ).toBe(true);
    expect(evaluateCondition({ type: 'COMPANION_PRESENT', companionId: 'salma' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'COMPANION_PRESENT', companionId: 'iyas' }, ctx)).toBe(false);
    expect(evaluateCondition({ type: 'SPELL_DISCOVERED', ruleId: 'int_water_earth' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'SPELL_DISCOVERED', ruleId: 'int_fire_air' }, ctx)).toBe(false);
    expect(evaluateCondition({ type: 'EVIDENCE_STATUS', evidenceId: 'ev_contested', status: 'contested' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'EVIDENCE_STATUS', evidenceId: 'ev_discredited', status: 'discredited' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'STAT_COMPARE', stat: 'knowledge', op: 'gte', value: 75 }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'STAT_COMPARE', stat: 'sanity', op: 'lt', value: 40 }, ctx)).toBe(false);
    expect(evaluateCondition({ type: 'COMPARE_COUNTERS', left: 'mercyChoices', op: 'gt', right: 'leaveChoices' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'COMPARE_COUNTERS', left: 'leaveChoices', op: 'gte', right: 'mercyChoices' }, ctx)).toBe(false);

    // 2. Non-linear EVIDENCE_AT_LEAST hierarchy (`contested` and `discredited` ALWAYS return false!)
    expect(POSITIVE_EVIDENCE_RANK.contested).toBeUndefined();
    expect(POSITIVE_EVIDENCE_RANK.discredited).toBeUndefined();
    expect(evaluateCondition({ type: 'EVIDENCE_AT_LEAST', evidenceId: 'ev_ver', status: 'corroborated' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'EVIDENCE_AT_LEAST', evidenceId: 'ev_single', status: 'corroborated' }, ctx)).toBe(false);
    expect(evaluateCondition({ type: 'EVIDENCE_AT_LEAST', evidenceId: 'ev_contested', status: 'rumor' }, ctx)).toBe(false);
    expect(evaluateCondition({ type: 'EVIDENCE_AT_LEAST', evidenceId: 'ev_discredited', status: 'rumor' }, ctx)).toBe(false);
    // Asking EVIDENCE_AT_LEAST with non-positive status is strictly 'invalid' -> false
    expect(
      evaluateConditionTriState({ type: 'EVIDENCE_AT_LEAST', evidenceId: 'ev_ver', status: 'contested' }, ctx)
    ).toBe('invalid');
    expect(
      evaluateCondition({ type: 'EVIDENCE_AT_LEAST', evidenceId: 'ev_ver', status: 'discredited' }, ctx)
    ).toBe(false);

    // 3. Combinators: all, any, not
    const repairingCurrent = rawV2Core.synergies[0].condition;
    expect(evaluateCondition(repairingCurrent, ctx)).toBe(true);
    expect(
      evaluateCondition(
        {
          type: 'any',
          conditions: [
            { type: 'FACT_PRESENT', factId: 'nope' },
            { type: 'COMPANION_PRESENT', companionId: 'siraj' }
          ]
        },
        ctx
      )
    ).toBe(true);
    expect(
      evaluateCondition(
        { type: 'not', condition: { type: 'FACT_PRESENT', factId: 'missing_fact' } },
        ctx
      )
    ).toBe(true);

    // 4. STRICT TRI-STATE FAIL-CLOSED INVARIANTS
    const unknownNode = { type: 'MALICIOUS_EVAL_NODE', expr: '1===1' };
    expect(evaluateConditionTriState(unknownNode, ctx)).toBe('invalid');
    expect(evaluateCondition(unknownNode, ctx)).toBe(false);

    // `not('invalid') === 'invalid'` (NEVER flips to true!)
    const notInvalid = { type: 'not', condition: unknownNode };
    expect(evaluateConditionTriState(notInvalid, ctx)).toBe('invalid');
    expect(evaluateCondition(notInvalid, ctx)).toBe(false);

    // `'invalid'` propagates through `all` even alongside `false`, and through `any` even alongside `ALWAYS`!
    const allWithFalseAndInvalid = {
      type: 'all',
      conditions: [{ type: 'FACT_PRESENT', factId: 'nope' }, unknownNode]
    };
    expect(evaluateConditionTriState(allWithFalseAndInvalid, ctx)).toBe('invalid');
    expect(evaluateConditionTriState({ type: 'not', condition: allWithFalseAndInvalid }, ctx)).toBe('invalid');
    expect(evaluateCondition({ type: 'not', condition: allWithFalseAndInvalid }, ctx)).toBe(false);

    const anyWithAlwaysAndInvalid = {
      type: 'any',
      conditions: [{ type: 'ALWAYS' }, unknownNode]
    };
    expect(evaluateConditionTriState(anyWithAlwaysAndInvalid, ctx)).toBe('invalid');
    expect(evaluateCondition(anyWithAlwaysAndInvalid, ctx)).toBe(false);

    // 5. maxDepth = 16 enforcement (even wrapped inside `not`)
    expect(CONDITION_EVALUATOR_MAX_DEPTH).toBe(16);
    let deepOk: ConditionNode = { type: 'ALWAYS' };
    for (let i = 0; i < 16; i++) {
      deepOk = { type: 'not', condition: deepOk };
    }
    expect(evaluateConditionTriState(deepOk, ctx)).toBe(true);

    const deepTooDeep: ConditionNode = { type: 'not', condition: deepOk };
    expect(evaluateConditionTriState(deepTooDeep, ctx)).toBe('invalid');
    expect(evaluateCondition(deepTooDeep, ctx)).toBe(false);
  });

  it('enforces PolicySystem transitions, stopConditions, review-before-sunset jumps, and ConsequenceScheduler determinism & cascade cap', () => {
    // 1. Terminal states can NEVER transition back to active or under_review
    const terminalStatuses: PolicyStatus[] = ['expired', 'terminated', 'breached'];
    for (const term of terminalStatuses) {
      expect(ALLOWED_POLICY_TRANSITIONS[term]).toEqual([]);
      expect(canTransitionPolicy(term, 'active')).toBe(false);
      expect(canTransitionPolicy(term, 'under_review')).toBe(false);
    }

    const templates = getV2PolicyTemplatesById();
    const policies = [] as ReturnType<typeof createDefaultWorldState>['activePolicies'];
    const activated = PolicySystem.activatePolicyFromTemplate(
      policies,
      templates.regional_energy_transition,
      4
    );
    expect(activated.policy.startStoryTick).toBe(4);
    expect(activated.policy.reviewStoryTick).toBe(7); // 4 + 3
    expect(activated.policy.sunsetStoryTick).toBe(10); // 4 + 6
    expect(activated.policy.autoRenew).toBe(false);
    expect(activated.policy.status).toBe('active');

    // Jumping directly from tick 4 to tick 12 (past BOTH review=7 and sunset=10): review executes BEFORE expiration!
    const jumpRes = PolicySystem.processPolicyLifecycleTicks(policies, 12);
    expect(jumpRes.reviewedIds).toEqual(['regional_energy_transition']);
    expect(jumpRes.expiredIds).toEqual(['regional_energy_transition']);
    expect(policies[0].status).toBe('expired');

    // Attempting to revive an expired policy fails cleanly
    const illegalRevive = PolicySystem.transitionPolicy(policies, 'regional_energy_transition', 'active');
    expect(illegalRevive.ok).toBe(false);
    expect(illegalRevive.reason).toBe('invalid_policy_transition');
    expect(policies[0].status).toBe('expired');

    // 2. stopConditions immediately terminate an active policy when triggered
    const wsStop = createDefaultWorldState();
    PolicySystem.activatePolicyFromTemplate(wsStop.activePolicies, templates.regional_energy_transition, 1);
    expect(wsStop.activePolicies[0].status).toBe('active');
    wsStop.facts.push('clinic_service_failed');
    const stopped = PolicySystem.evaluateStopConditions(wsStop.activePolicies, { worldState: wsStop });
    expect(stopped).toEqual(['regional_energy_transition']);
    expect(wsStop.activePolicies[0].status).toBe('terminated');

    // 3. ConsequenceScheduler: storyTickAdvancedLevelIds anti-replay guard + schedule dedup + deterministic sort + cascade cap (4)
    const ws = createDefaultWorldState();
    expect(ConsequenceScheduler.advanceStoryTickForLevel(ws, 'w1_l1')).toEqual({
      advanced: true,
      storyTick: 1,
      levelId: 'w1_l1'
    });
    // Replaying w1_l1 NEVER advances storyTick again!
    expect(ConsequenceScheduler.advanceStoryTickForLevel(ws, 'w1_l1')).toEqual({
      advanced: false,
      storyTick: 1,
      levelId: 'w1_l1'
    });

    // Deterministic sort: dueStoryTick ASC, priority DESC, id ASC
    expect(ConsequenceScheduler.schedule(ws, 'c_b', 2, 50)).toBe(true);
    expect(ConsequenceScheduler.schedule(ws, 'c_a', 2, 50)).toBe(true);
    expect(ConsequenceScheduler.schedule(ws, 'c_high', 2, 90)).toBe(true);
    expect(ConsequenceScheduler.schedule(ws, 'c_soon', 1, 10)).toBe(true);
    // Duplicate schedule in pending is ignored
    expect(ConsequenceScheduler.schedule(ws, 'c_a', 1, 99)).toBe(false);

    expect(ws.pendingConsequences.map((p) => p.id)).toEqual(['c_soon', 'c_high', 'c_a', 'c_b']);

    // Cascade depth cap = 4: chain depth 0 -> 1 -> 2 -> 3 -> 4 executes, depth 5 is BLOCKED!
    expect(MAX_CONSEQUENCE_CASCADE_DEPTH).toBe(4);
    const wsChain = createDefaultWorldState();
    const chainDefs: Record<string, ConsequenceDefinition> = {};
    for (let i = 0; i <= 5; i++) {
      chainDefs[`chain_${i}`] = {
        id: `chain_${i}`,
        dueOffsetStoryTicks: 0,
        priority: 50,
        condition: { type: 'ALWAYS' },
        effects: i < 5 ? { schedules: [`chain_${i + 1}`] } : {}
      };
    }
    ConsequenceScheduler.schedule(wsChain, 'chain_0', 0, 50);
    const report = ConsequenceScheduler.processDueConsequences(
      wsChain,
      chainDefs,
      () => ({ worldState: wsChain }),
      (def, _item, scheduleChild) => {
        for (const nextId of def.effects.schedules ?? []) {
          scheduleChild(nextId);
        }
      }
    );
    expect(report.executedIds).toEqual(['chain_0', 'chain_1', 'chain_2', 'chain_3', 'chain_4']);
    expect(report.blockedByCascadeCapIds).toEqual(['chain_5']);
    expect(report.maxDepthReached).toBe(4);
    // Scheduling an already completed consequence is strictly ignored!
    expect(ConsequenceScheduler.schedule(wsChain, 'chain_0', 0, 50)).toBe(false);
  });

  it('applies decisions atomically with rollback on commit failure, terminates conflicting regional policies, and builds 4-axis epilogue variants', () => {
    expect(resolveDecisionAlias('w3_choice')).toBe('w3_temporary_decree');
    expect(resolveLevelIdFromDecisionId('w3_temporary_decree')).toBe('w3_choice');

    const save = createDefaultSaveData(1_765_000_000_000);
    const beforeFailureSnapshot = safeClone(save);

    // 1. Fails availability check when `energy_ledger_verified` is absent
    const unavailable = WorldStateSystem.applyDecisionAtomically({
      saveData: save,
      decisionOrLevelId: 'w3_choice',
      choiceId: 'accept_with_safeguards',
      commitSave: () => true
    });
    expect(unavailable.ok).toBe(false);
    expect(unavailable.error).toBe('choice_unavailable');
    expect(save).toEqual(beforeFailureSnapshot);

    // Enable required fact
    WorldStateSystem.setFact(save.worldState, 'energy_ledger_verified');
    const preCommitFailSnapshot = safeClone(save);

    // 2. Full ROLLBACK when commitSave fails (returns false or throws)
    const rolledBackRes = WorldStateSystem.applyDecisionAtomically({
      saveData: save,
      decisionOrLevelId: 'w3_choice',
      choiceId: 'accept_with_safeguards',
      commitSave: () => false
    });
    expect(rolledBackRes.ok).toBe(false);
    expect(rolledBackRes.rolledBack).toBe(true);
    expect(rolledBackRes.error).toBe('commit_failed');
    expect(save).toEqual(preCommitFailSnapshot);

    // 3. Successful atomic commit: creates policy, sets pending fact (NOT reviewed yet!), schedules review
    const storage = makeStorage();
    const saveSys = new SaveSystem(storage);
    const okRes = WorldStateSystem.applyDecisionAtomically({
      saveData: save,
      decisionOrLevelId: 'w3_choice',
      choiceId: 'accept_with_safeguards',
      commitSave: (draft) => saveSys.save(draft)
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.createdPolicyId).toBe('regional_energy_transition');
    expect(okRes.scheduledConsequenceIds).toEqual(['review_regional_energy_policy']);
    expect(save.chapterChoicesMade.w3_choice).toBe('accept_with_safeguards');
    expect(save.decisionLedger).toHaveLength(1);
    expect(save.decisionLedger[0].decisionId).toBe('w3_temporary_decree');
    expect(save.worldState.facts).toContain('temporary_policy_pending_review');
    expect(save.worldState.facts).not.toContain('temporary_policy_reviewed');
    expect(save.worldState.activePolicies[0].status).toBe('active');
    expect(save.worldState.activePolicies[0].reviewStoryTick).toBe(3);
    expect(save.worldState.activePolicies[0].sunsetStoryTick).toBe(6);

    // Advance 3 unique stages -> review consequence fires, policy becomes under_review, fact `temporary_policy_reviewed` is set!
    WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l3');
    WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l4');
    const tick3 = WorldStateSystem.advanceStoryTickAndProcess(save, 'w3_l5');
    expect(tick3.tickResult.storyTick).toBe(3);
    expect(tick3.consequenceReport.executedIds).toContain('review_regional_energy_policy');
    expect(save.worldState.facts).toContain('temporary_policy_reviewed');
    expect(save.worldState.activePolicies[0].status).toBe('under_review');

    // 4. Switching decision on the same region ('astral') terminates the conflicting policy atomically & appends ledger (never erases!)
    const switchRes = WorldStateSystem.applyDecisionAtomically({
      saveData: save,
      decisionOrLevelId: 'w3_temporary_decree',
      choiceId: 'reject_immediately',
      commitSave: (draft) => saveSys.save(draft)
    });
    expect(switchRes.ok).toBe(true);
    expect(switchRes.terminatedPolicyIds).toEqual(['regional_energy_transition']);
    expect(save.worldState.activePolicies[0].status).toBe('terminated');
    expect(save.decisionLedger).toHaveLength(2); // Append-only: prior entry never deleted!
    expect(save.decisionLedger[0].sequence).toBe(1);
    expect(save.decisionLedger[1].sequence).toBe(2);

    // 5. 4-axis Epilogue Variants (`policy`, `archive`, `brothers`, `mother`)
    WorldStateSystem.setFact(save.worldState, 'archive_disclosed_publicly');
    WorldStateSystem.setFact(save.worldState, 'queen_arwa_sacrifice_verified');
    const epilogues = WorldStateSystem.buildEpilogueVariants(
      WorldStateSystem.buildEvalContext(save)
    );
    expect(epilogues.map((e) => e.axis)).toEqual(['policy', 'archive', 'brothers', 'mother']);
    expect(epilogues.map((e) => e.id)).toEqual([
      'epi_policy_reviewed',
      'epi_archive_public',
      'epi_brothers_fractured',
      'epi_mother_truth_found'
    ]);
  });

  it('migrates legacy chapterChoicesMade once to legacyRecord:true, blocks Dev Lab reversal, isolates storyTick from nowMs, and guarantees SaveSystem.reset() never re-imports kol_save_v2_2', () => {
    const now = 1_765_000_000_000;
    const storage = makeStorage();

    // Seed authentic signed kol_save_v2_2 with legacy chapterChoicesMade
    const v2Payload = sanitizeV2SaveData(
      {
        schemaVersion: '2.2.0',
        language: 'ar',
        currentWorldId: 3,
        currentLevelId: 'w3_l4',
        unlockedLevelIds: ['w1_l1', 'w2_l1', 'w3_l4'],
        rewardedLevelIds: ['w1_l3', 'w2_l1'],
        chapterChoicesMade: {
          w1_choice: 'w1_demand_truth',
          w3_choice: 'w3_heal_guard'
        },
        vitals: {
          hp: 70,
          maxHp: 100,
          mana: 60,
          maxMana: 100,
          fatigue: 22,
          maxFatigue: 100,
          elixirs: 2,
          lastSessionAt: now - 3_600_000,
          maxSeenWallClockMs: now + 10_000
        },
        narrative: {
          soul: 80,
          sanity: 75,
          knowledge: 30,
          deaths: 1,
          forbiddenMerges: 0,
          mercyChoices: 2,
          leaveChoices: 0,
          motherEchoUsed: false
        },
        spellLog: {},
        insightBonusClaimed: false,
        settings: { mutedSfx: false, mutedMusic: false, reducedMotion: false },
        curseTriggered: true,
        bloodDebugEnabled: false
      },
      now
    );
    const signedLegacyRaw = JSON.stringify({
      v: 1,
      payload: v2Payload,
      sig: computeSaveIntegritySig(v2Payload)
    });
    storage.setItem(LEGACY_SAVE_STORAGE_KEY, signedLegacyRaw);

    const saveSys = new SaveSystem(storage);
    const migrated = saveSys.load(now);

    // One-time deterministic migration to decisionLedger with legacyRecord: true & storyTick = 0
    expect(migrated.worldState.storyTick).toBe(0);
    expect(migrated.vitals.maxSeenWallClockMs).toBe(now + 10_000);
    expect(migrated.decisionLedger).toHaveLength(2);
    expect(migrated.decisionLedger[0]).toMatchObject({
      decisionId: 'w1_choice',
      choiceId: 'w1_demand_truth',
      sequence: 1,
      storyTick: 0,
      companionsPresent: [],
      evidenceSnapshot: [],
      legacyRecord: true
    });
    expect(migrated.decisionLedger[1]).toMatchObject({
      decisionId: 'w3_temporary_decree', // alias resolved deterministically!
      choiceId: 'w3_heal_guard',
      sequence: 2,
      storyTick: 0,
      legacyRecord: true
    });

    // Re-running migrateLegacyChapterChoices is strictly idempotent (no duplicate decisionId)
    const idempotentLedger = migrateLegacyChapterChoices(
      migrated.chapterChoicesMade,
      migrated.decisionLedger
    );
    expect(idempotentLedger).toHaveLength(2);

    // Dev Lab reversal of legacyRecord is blocked in both DecisionLedger, StorySystem, and WorldStateSystem!
    const ledger = new DecisionLedger(migrated.decisionLedger);
    expect(ledger.canReverseInDevLab('w1_choice')).toEqual({
      allowed: false,
      reason: 'legacy_record_protected'
    });
    expect(ledger.canReverseInDevLab('w3_choice')).toEqual({
      allowed: false,
      reason: 'legacy_record_protected'
    });

    const story = new StorySystem(migrated.narrative);
    const w1ChoiceOpts = findCampaignNode('w1_choice')!.level.choices!;
    const blockedStory = story.applyChoiceOption(
      w1ChoiceOpts[1],
      'w1_choice',
      migrated.chapterChoicesMade,
      w1ChoiceOpts,
      migrated.decisionLedger
    );
    expect(blockedStory.applied).toBe(false);
    expect(blockedStory.blockedByLegacyRecord).toBe(true);

    const blockedAtomic = WorldStateSystem.applyDecisionAtomically({
      saveData: migrated,
      decisionOrLevelId: 'w1_choice',
      choiceId: 'w1_hide_eyes',
      commitSave: () => true,
      isDevLabOverride: true
    });
    expect(blockedAtomic.ok).toBe(false);
    expect(blockedAtomic.error).toBe('legacy_record_protected');

    // Advancing wall-clock time (+72h) NEVER changes storyTick!
    migrated.worldState.storyTick = 5;
    saveSys.save(migrated);
    const reloadedLater = saveSys.load(now + 72 * 3_600_000);
    expect(reloadedLater.worldState.storyTick).toBe(5);

    // CRITICAL: SaveSystem.reset() writes a signed empty kol_save_v3_0 so subsequent load()
    // returns empty v3.0 state and NEVER re-imports kol_save_v2_2's old chapterChoicesMade!
    const afterReset = saveSys.reset(now + 100_000);
    expect(afterReset.decisionLedger).toEqual([]);
    expect(afterReset.chapterChoicesMade).toEqual({});
    expect(afterReset.worldState.storyTick).toBe(0);

    // kol_save_v3_0 exists as signed envelope AND kol_save_v2_2 remains strictly untouched!
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    expect(storage.getItem(LEGACY_SAVE_STORAGE_KEY)).toBe(signedLegacyRaw);

    const freshLoadAfterReset = new SaveSystem(storage).load(now + 200_000);
    expect(freshLoadAfterReset.decisionLedger).toEqual([]);
    expect(freshLoadAfterReset.chapterChoicesMade).toEqual({});
    expect(freshLoadAfterReset.narrative.knowledge).toBe(0);
    expect(freshLoadAfterReset.worldState.storyTick).toBe(0);
  });

  it('simulates all 32 decision paths across insight=0 and insight=15 verifying 4/4 reachable endings, 0 dead endings, and 0 crowning for choice_free_departure', () => {
    const mandatoryKnowledge = getAllCampaignNodes().reduce(
      (sum, { level }) => sum + (level.knowledgeReward ?? 0),
      0
    );
    expect(mandatoryKnowledge).toBe(44);

    const w1Choices = getV2DecisionById('w1_choice')!.choices; // 2
    const w2Choices = findCampaignNode('w2_choice')!.level.choices!; // 2
    const w3Choices = getV2DecisionById('w3_temporary_decree')!.choices; // 4
    const w4Choices = findCampaignNode('w4_choice')!.level.choices!; // 2
    expect(w1Choices.length * w2Choices.length * w3Choices.length * w4Choices.length).toBe(32);

    const counts: Record<EndingId, number> = {
      ending_death_silent: 0,
      ending_rosy_delusion: 0,
      ending_sovereign_redress: 0,
      ending_free_departure: 0
    };
    let freeDepartureCrownedCount = 0;

    for (const insightBonus of [0, 15]) {
      let pathCount = 0;

      for (const c1 of w1Choices) {
        for (const c2 of w2Choices) {
          for (const c3 of w3Choices) {
            for (const c4 of w4Choices) {
              pathCount += 1;
              const story = new StorySystem(createDefaultNarrative());
              story.applyNarrativeDelta({
                knowledge: mandatoryKnowledge + insightBonus,
                sanity: insightBonus > 0 ? 5 : 0
              });

              if (c1.narrativeDelta) story.applyNarrativeDelta(c1.narrativeDelta);
              story.applyNarrativeDelta(c2.effect);
              if (c3.narrativeDelta) story.applyNarrativeDelta(c3.narrativeDelta);
              story.applyNarrativeDelta(c4.effect);

              const ending = story.evaluateEnding(undefined, {
                atEndingGate: true,
                w4ChoiceId: c4.id
              });
              counts[ending] += 1;

              if (c4.id === 'choice_free_departure' && ending === 'ending_sovereign_redress') {
                freeDepartureCrownedCount += 1;
              }
            }
          }
        }
      }

      expect(pathCount).toBe(32);
    }

    // All 3 survivor endings strictly reachable >= 1 across the 32 paths (insight 0 & 15)
    expect(counts.ending_rosy_delusion).toBeGreaterThanOrEqual(1);
    expect(counts.ending_sovereign_redress).toBeGreaterThanOrEqual(1);
    expect(counts.ending_free_departure).toBeGreaterThanOrEqual(1);
    // ZERO crowning when player chooses `choice_free_departure`!
    expect(freeDepartureCrownedCount).toBe(0);

    // Explicit edge checks for the fixed ending thresholds:
    const edgeStory = new StorySystem();
    // 1. 44 + 15 = 59 does NOT fall into rosy_delusion (fixed 59 < 60 gap!)
    expect(
      edgeStory.evaluateEnding(
        { ...createDefaultNarrative(), knowledge: 59, sanity: 70, mercyChoices: 0, leaveChoices: 3 },
        { atEndingGate: true, w4ChoiceId: 'choice_free_departure' }
      )
    ).toBe('ending_free_departure');

    // 2. Strict `mercyChoices > leaveChoices` (tie 2 === 2 does NOT crown!)
    expect(
      edgeStory.evaluateEnding(
        { ...createDefaultNarrative(), knowledge: 85, sanity: 70, mercyChoices: 2, leaveChoices: 2 },
        { atEndingGate: true, w4ChoiceId: 'choice_throne_justice' }
      )
    ).toBe('ending_free_departure');

    // 3. Mid-game evaluation (`atEndingGate: false`): low knowledge does NOT trigger rosy_delusion, sanity <= 15 DOES!
    expect(
      edgeStory.evaluateEnding(
        { ...createDefaultNarrative(), knowledge: 12, sanity: 70 },
        { atEndingGate: false }
      )
    ).toBe('ending_free_departure');
    expect(
      edgeStory.evaluateEnding(
        { ...createDefaultNarrative(), knowledge: 85, sanity: 15 },
        { atEndingGate: false }
      )
    ).toBe('ending_rosy_delusion');

    // 4. Explicit reachability of `ending_death_silent` (4th ending -> 4/4 endings reachable, 0 dead endings!)
    const doomStory = new StorySystem();
    const drop1 = doomStory.applyNarrativeDelta({ soul: -100 });
    expect(drop1.motherEcho.triggered).toBe(true);
    expect(doomStory.isPermanentDeath()).toBe(false);

    const drop2 = doomStory.applyNarrativeDelta({ soul: -18 });
    expect(drop2.isPermanentDeath).toBe(true);
    const deathEndingBySoul = doomStory.evaluateEnding(undefined, { atEndingGate: false });
    expect(deathEndingBySoul).toBe('ending_death_silent');

    const deathEndingByCollapses = edgeStory.evaluateEnding(
      { ...createDefaultNarrative(), soul: 50, deaths: 12 },
      { atEndingGate: false }
    );
    expect(deathEndingByCollapses).toBe('ending_death_silent');
  });
});
