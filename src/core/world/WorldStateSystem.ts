import rawV2Core from '../../data/v2_core.json';
import type {
  ConsequenceDefinition,
  DecisionLedgerEntry,
  EpilogueAxis,
  EpilogueVariantDefinition,
  EvidenceRecord,
  EvidenceStatus,
  GameSaveData,
  LocalizedText,
  NarrativeState,
  PolicyTemplate,
  V2CoreSchemaData,
  V2DecisionChoiceDefinition,
  V2DecisionDefinition,
  WorldState
} from '../../types/gameTypes';
import {
  evaluateCondition,
  type ConditionEvalContext
} from './ConditionEvaluator';
import { CompanionSystem } from './CompanionSystem';
import {
  ConsequenceScheduler,
  type AdvanceStoryTickResult,
  type ConsequenceExecutionReport
} from './ConsequenceScheduler';
import {
  DecisionLedger,
  LEVEL_ID_ALIASES,
  resolveDecisionAlias,
  resolveLevelIdFromDecisionId
} from './DecisionLedger';
import { PolicySystem, type PolicyTickResult } from './PolicySystem';

const V2_DATA = rawV2Core as unknown as V2CoreSchemaData;

const EPILOGUE_AXIS_ORDER: readonly EpilogueAxis[] = ['policy', 'archive', 'brothers', 'mother'];

/**
 * Android WebView-safe deep clone (supports older WebViews without global `structuredClone`).
 */
export function safeClone<T>(state: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state)) as T;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createDefaultWorldState(): WorldState {
  const init = V2_DATA.initialWorldState;
  if (!init) {
    return {
      storyTick: 0,
      facts: [],
      network: { heartEfficiency: 72, solarisLoad: 85, astralDrain: 68 },
      regions: {
        solaris: { stability: 82, services: 90 },
        astral: { stability: 44, services: 38 }
      },
      institutions: {},
      factions: {},
      royalFamily: {},
      activePolicies: [],
      evidence: [],
      companionsPresent: [],
      pendingConsequences: [],
      completedConsequenceIds: [],
      rewardedSpellKnowledgeKeys: [],
      storyTickAdvancedLevelIds: []
    };
  }

  const cloned = safeClone(init);
  return {
    ...cloned,
    companionsPresent: Array.isArray(cloned.companionsPresent) ? cloned.companionsPresent : []
  };
}

export function getV2DecisionDefinitions(): readonly V2DecisionDefinition[] {
  return V2_DATA.decisions ?? [];
}

export function getV2DecisionById(decisionOrLevelId: string): V2DecisionDefinition | null {
  const canonical = resolveDecisionAlias(decisionOrLevelId);
  return (
    getV2DecisionDefinitions().find(
      (d) => d.id === canonical || d.levelId === decisionOrLevelId
    ) ?? null
  );
}

export function getV2PolicyTemplatesById(): Record<string, PolicyTemplate> {
  const map: Record<string, PolicyTemplate> = {};
  for (const policy of V2_DATA.policies ?? []) {
    map[policy.policyId] = policy;
  }
  return map;
}

export function getV2ConsequencesById(): Record<string, ConsequenceDefinition> {
  const map: Record<string, ConsequenceDefinition> = {};
  for (const con of V2_DATA.consequences ?? []) {
    map[con.id] = con;
  }
  return map;
}

export function getV2EpilogueVariants(): readonly EpilogueVariantDefinition[] {
  return V2_DATA.epilogueVariants ?? [];
}

export interface AtomicDecisionInput {
  saveData: GameSaveData;
  decisionOrLevelId: string;
  choiceId: string;
  commitSave: (candidate: GameSaveData) => boolean;
  decisionDef?: V2DecisionDefinition;
  policyTemplatesById?: Readonly<Record<string, PolicyTemplate>>;
  consequencesById?: Readonly<Record<string, ConsequenceDefinition>>;
  isDevLabOverride?: boolean;
}

export type AtomicDecisionError =
  | 'unknown_decision'
  | 'unknown_choice'
  | 'choice_unavailable'
  | 'legacy_record_protected'
  | 'unknown_policy_template'
  | 'unknown_consequence'
  | 'commit_failed';

export interface AtomicDecisionResult {
  ok: boolean;
  rolledBack: boolean;
  error?: AtomicDecisionError;
  entry?: DecisionLedgerEntry;
  createdPolicyId?: string;
  terminatedPolicyIds: string[];
  scheduledConsequenceIds: string[];
  soloFallbackApplied?: boolean;
  extraFatigueApplied?: number;
}

export interface StoryTickAdvanceBundle {
  tickResult: AdvanceStoryTickResult;
  stopTerminatedPolicyIds: string[];
  consequenceReport: ConsequenceExecutionReport;
  policyTickResult: PolicyTickResult;
}

export interface EpilogueVariantItem {
  id: string;
  axis: EpilogueAxis;
  text: LocalizedText;
}

function applyNarrativeDeltaInPlace(
  narrative: NarrativeState,
  delta?: Partial<
    Pick<NarrativeState, 'soul' | 'sanity' | 'knowledge' | 'mercyChoices' | 'leaveChoices'>
  >
): void {
  if (!delta) return;
  if (typeof delta.soul === 'number') {
    narrative.soul = clamp(narrative.soul + delta.soul, 0, 100);
  }
  if (typeof delta.sanity === 'number') {
    narrative.sanity = clamp(narrative.sanity + delta.sanity, 0, 100);
  }
  if (typeof delta.knowledge === 'number') {
    narrative.knowledge = clamp(narrative.knowledge + delta.knowledge, 0, 100);
  }
  if (typeof delta.mercyChoices === 'number') {
    narrative.mercyChoices = Math.max(0, narrative.mercyChoices + delta.mercyChoices);
  }
  if (typeof delta.leaveChoices === 'number') {
    narrative.leaveChoices = Math.max(0, narrative.leaveChoices + delta.leaveChoices);
  }
}

function addFactUnique(worldState: WorldState, factId: string): void {
  if (factId && !worldState.facts.includes(factId)) {
    worldState.facts.push(factId);
  }
}

function removeFact(worldState: WorldState, factId: string): void {
  const idx = worldState.facts.indexOf(factId);
  if (idx >= 0) {
    worldState.facts.splice(idx, 1);
  }
}

function collectAffectedRegionsForDecision(
  decisionDef: V2DecisionDefinition,
  choice: V2DecisionChoiceDefinition,
  policyTemplatesById: Readonly<Record<string, PolicyTemplate>>
): string[] {
  const regions = new Set<string>();
  for (const r of decisionDef.affectedRegions ?? []) regions.add(r);
  for (const r of choice.affectedRegions ?? []) regions.add(r);
  if (choice.createsPolicy && policyTemplatesById[choice.createsPolicy]) {
    for (const r of policyTemplatesById[choice.createsPolicy].affectedRegions) {
      regions.add(r);
    }
  }
  // If any sibling choice in this decision creates a policy, switching choices affects those regions too
  for (const sibling of decisionDef.choices) {
    if (sibling.createsPolicy && policyTemplatesById[sibling.createsPolicy]) {
      for (const r of policyTemplatesById[sibling.createsPolicy].affectedRegions) {
        regions.add(r);
      }
    }
  }
  return Array.from(regions);
}

export class WorldStateSystem {
  public static resolveDecisionId(levelOrDecisionId: string): string {
    return resolveDecisionAlias(levelOrDecisionId);
  }

  public static resolveLevelId(decisionOrLevelId: string): string {
    return resolveLevelIdFromDecisionId(decisionOrLevelId);
  }

  public static buildEvalContext(saveData: GameSaveData): ConditionEvalContext {
    return {
      worldState: saveData.worldState,
      decisionLedger: saveData.decisionLedger,
      chapterChoicesMade: saveData.chapterChoicesMade,
      narrative: saveData.narrative,
      spellLog: saveData.spellLog,
      levelIdAliases: LEVEL_ID_ALIASES
    };
  }

  public static setFact(worldState: WorldState, factId: string): void {
    addFactUnique(worldState, factId);
  }

  public static clearFact(worldState: WorldState, factId: string): void {
    removeFact(worldState, factId);
  }

  /**
   * Epilogue axis fact producers for non-policy chapter choices (`archive` and `brothers`):
   * - `w2_choice`: `w2_memorize_names` sets `archive_disclosed_publicly` (`w2_close_ledger` clears it -> `epi_archive_sealed`).
   * - `w4_choice`: `choice_throne_justice` sets `brothers_reconciled_council` iff at least one of
   *   (`w1_truth_requested` || `temporary_policy_reviewed` || `alternative_network_prepared`) is present;
   *   otherwise leaves it absent (-> `epi_brothers_fractured`).
   */
  public static applyChapterChoiceOutcomeFacts(
    saveData: GameSaveData,
    choiceLevelId: string,
    choiceId: string
  ): string[] {
    const factsAdded: string[] = [];
    const ws = saveData.worldState;

    if (choiceLevelId === 'w2_choice') {
      if (choiceId === 'w2_memorize_names') {
        addFactUnique(ws, 'archive_disclosed_publicly');
        factsAdded.push('archive_disclosed_publicly');
      } else {
        removeFact(ws, 'archive_disclosed_publicly');
      }
    } else if (choiceLevelId === 'w4_choice') {
      const canReconcileBrothers =
        choiceId === 'choice_throne_justice' &&
        (ws.facts.includes('w1_truth_requested') ||
          ws.facts.includes('temporary_policy_reviewed') ||
          ws.facts.includes('alternative_network_prepared'));

      if (canReconcileBrothers) {
        addFactUnique(ws, 'brothers_reconciled_council');
        factsAdded.push('brothers_reconciled_council');
      } else {
        removeFact(ws, 'brothers_reconciled_council');
      }
    }

    return factsAdded;
  }

  /**
   * Mother epilogue axis fact producer (`queen_arwa_sacrifice_verified`):
   * Evaluated at `w4_l4` completion / `w4_mother_final_whisper` STRICTLY AFTER adding `w4_l4`'s
   * `knowledgeReward` (+2) — sets `queen_arwa_sacrifice_verified` when
   * `(archive_disclosed_publicly || narrative.knowledge >= 65)`.
   */
  public static evaluateMotherTruthAtW4L4(saveData: GameSaveData): boolean {
    const ws = saveData.worldState;
    const verified =
      ws.facts.includes('archive_disclosed_publicly') || saveData.narrative.knowledge >= 65;
    if (verified) {
      addFactUnique(ws, 'queen_arwa_sacrifice_verified');
    }
    return verified;
  }

  /**
   * Pure stage completion pipeline guaranteeing `knowledgeReward` (anti-farmed via `rewardedLevelIds`)
   * is applied STRICTLY BEFORE `advanceStoryTickAndProcess` evaluates `w4_l4` mother truth.
   */
  public static completeStageWithKnowledgeReward(
    saveData: GameSaveData,
    completedLevelId: string,
    knowledgeReward = 0,
    consequencesById: Readonly<Record<string, ConsequenceDefinition>> = getV2ConsequencesById()
  ): { knowledgeAwarded: number; tickBundle: StoryTickAdvanceBundle } {
    let knowledgeAwarded = 0;
    if (knowledgeReward > 0 && !saveData.rewardedLevelIds.includes(completedLevelId)) {
      saveData.rewardedLevelIds.push(completedLevelId);
      const before = saveData.narrative.knowledge;
      saveData.narrative.knowledge = clamp(before + knowledgeReward, 0, 100);
      knowledgeAwarded = saveData.narrative.knowledge - before;
    }

    const tickBundle = WorldStateSystem.advanceStoryTickAndProcess(
      saveData,
      completedLevelId,
      consequencesById
    );

    return { knowledgeAwarded, tickBundle };
  }

  public static upsertEvidence(
    worldState: WorldState,
    evidenceId: string,
    status: EvidenceStatus,
    options?: { source?: string; note?: LocalizedText }
  ): EvidenceRecord {
    const existing = worldState.evidence.find((e) => e.evidenceId === evidenceId);
    if (existing) {
      existing.status = status;
      existing.updatedAtStoryTick = worldState.storyTick;
      if (options?.source !== undefined) existing.source = options.source;
      if (options?.note !== undefined) existing.note = options.note;
      return existing;
    }

    const record: EvidenceRecord = {
      evidenceId,
      status,
      updatedAtStoryTick: worldState.storyTick,
      ...(options?.source ? { source: options.source } : {}),
      ...(options?.note ? { note: options.note } : {})
    };
    worldState.evidence.push(record);
    return record;
  }

  /**
   * Atomic decision application pipeline:
   * `validateAll -> safeClone -> apply -> commit(save)` with full rollback on any failure.
   */
  public static applyDecisionAtomically(input: AtomicDecisionInput): AtomicDecisionResult {
    const {
      saveData,
      decisionOrLevelId,
      choiceId,
      commitSave,
      isDevLabOverride = false
    } = input;

    const policyTemplatesById = input.policyTemplatesById ?? getV2PolicyTemplatesById();
    const consequencesById = input.consequencesById ?? getV2ConsequencesById();
    const canonicalDecisionId = resolveDecisionAlias(decisionOrLevelId);

    // 1. VALIDATE ALL (read-only against current state)
    const decisionDef = input.decisionDef ?? getV2DecisionById(canonicalDecisionId);
    if (!decisionDef) {
      return {
        ok: false,
        rolledBack: false,
        error: 'unknown_decision',
        terminatedPolicyIds: [],
        scheduledConsequenceIds: []
      };
    }

    const choice = decisionDef.choices.find((c) => c.id === choiceId);
    if (!choice) {
      return {
        ok: false,
        rolledBack: false,
        error: 'unknown_choice',
        terminatedPolicyIds: [],
        scheduledConsequenceIds: []
      };
    }

    const currentLedger = new DecisionLedger(saveData.decisionLedger);
    if (isDevLabOverride && !currentLedger.canReverseInDevLab(canonicalDecisionId).allowed) {
      return {
        ok: false,
        rolledBack: false,
        error: 'legacy_record_protected',
        terminatedPolicyIds: [],
        scheduledConsequenceIds: []
      };
    }

    if (choice.availability) {
      const ctx = WorldStateSystem.buildEvalContext(saveData);
      if (!evaluateCondition(choice.availability, ctx)) {
        return {
          ok: false,
          rolledBack: false,
          error: 'choice_unavailable',
          terminatedPolicyIds: [],
          scheduledConsequenceIds: []
        };
      }
    }

    if (choice.createsPolicy && !policyTemplatesById[choice.createsPolicy]) {
      return {
        ok: false,
        rolledBack: false,
        error: 'unknown_policy_template',
        terminatedPolicyIds: [],
        scheduledConsequenceIds: []
      };
    }

    for (const conId of choice.schedules ?? []) {
      if (!consequencesById[conId]) {
        return {
          ok: false,
          rolledBack: false,
          error: 'unknown_consequence',
          terminatedPolicyIds: [],
          scheduledConsequenceIds: []
        };
      }
    }

    // 2. SAFE CLONE (zero mutation on live saveData until commit succeeds!)
    const draft = safeClone(saveData);

    // 3. APPLY ALL MUTATIONS ON DRAFT
    const affectedRegions = collectAffectedRegionsForDecision(
      decisionDef,
      choice,
      policyTemplatesById
    );
    const terminatedPolicyIds: string[] = [];
    let createdPolicyId: string | undefined;

    if (choice.createsPolicy) {
      const template = policyTemplatesById[choice.createsPolicy];
      const activation = PolicySystem.activatePolicyFromTemplate(
        draft.worldState.activePolicies,
        template,
        draft.worldState.storyTick
      );
      createdPolicyId = activation.policy.policyId;
      terminatedPolicyIds.push(...activation.terminatedConflictingIds);
    } else if (affectedRegions.length > 0) {
      // Switching to a non-policy choice in the same region terminates any conflicting regional policy
      const terminated = PolicySystem.terminateConflictingPoliciesForRegions(
        draft.worldState.activePolicies,
        affectedRegions
      );
      terminatedPolicyIds.push(...terminated);
    }

    const factsSet: string[] = [];
    for (const fact of choice.factsSet ?? []) {
      addFactUnique(draft.worldState, fact);
      factsSet.push(fact);
    }

    const scheduledConsequenceIds: string[] = [];
    for (const conId of choice.schedules ?? []) {
      const conDef = consequencesById[conId];
      if (
        ConsequenceScheduler.schedule(
          draft.worldState,
          conDef.id,
          conDef.dueOffsetStoryTicks,
          conDef.priority,
          { sourceDecisionId: decisionDef.id, cascadeDepth: 0 }
        )
      ) {
        scheduledConsequenceIds.push(conDef.id);
      }
    }

    applyNarrativeDeltaInPlace(draft.narrative, choice.narrativeDelta);

    // Apply soloFallback fatigue penalty cleanly when synergy companions (`salma` + `siraj`) are absent
    let soloFallbackApplied = false;
    let extraFatigueApplied = 0;
    if (choice.soloFallback && choice.soloFallback.extraFatigue > 0) {
      const hasSynergyTeam = CompanionSystem.hasBothSliceCompanions(draft.worldState);
      if (!hasSynergyTeam) {
        soloFallbackApplied = true;
        extraFatigueApplied = choice.soloFallback.extraFatigue;
        draft.vitals.fatigue = clamp(
          Math.round((draft.vitals.fatigue + extraFatigueApplied) * 100) / 100,
          0,
          draft.vitals.maxFatigue
        );
      }
    }

    const draftLedger = new DecisionLedger(draft.decisionLedger);
    const entry = draftLedger.recordDecision({
      decisionId: decisionDef.id,
      choiceId: choice.id,
      chapterId: decisionDef.chapterId,
      storyTick: draft.worldState.storyTick,
      evidence: draft.worldState.evidence,
      companionsPresent: draft.worldState.companionsPresent,
      effectsApplied: {
        factsSet,
        policyCreated: createdPolicyId,
        policiesTerminated: terminatedPolicyIds,
        consequencesScheduled: scheduledConsequenceIds,
        narrativeDelta: choice.narrativeDelta ? { ...choice.narrativeDelta } : undefined
      }
    });

    // Keep chapterChoicesMade synchronized under the campaign levelId (e.g. w3_choice)
    draft.chapterChoicesMade[decisionDef.levelId] = choice.id;

    // 4. COMMIT (save) with full automatic ROLLBACK on failure!
    let committed = false;
    try {
      committed = Boolean(commitSave(draft));
    } catch {
      committed = false;
    }

    if (!committed) {
      // Original `saveData` was NEVER touched -> guaranteed atomic rollback
      return {
        ok: false,
        rolledBack: true,
        error: 'commit_failed',
        terminatedPolicyIds: [],
        scheduledConsequenceIds: []
      };
    }

    // Commit draft state back into live `saveData` object reference while preserving
    // `saveData.narrative` and `saveData.vitals` object identities so StorySystem & PrincessVitalsSystem stay live-synced!
    saveData.worldState = draft.worldState;
    saveData.decisionLedger = draft.decisionLedger;
    saveData.chapterChoicesMade = draft.chapterChoicesMade;
    Object.assign(saveData.narrative, draft.narrative);
    Object.assign(saveData.vitals, draft.vitals);

    return {
      ok: true,
      rolledBack: false,
      entry,
      createdPolicyId,
      terminatedPolicyIds,
      scheduledConsequenceIds,
      soloFallbackApplied,
      extraFatigueApplied
    };
  }

  /**
   * Advances `storyTick` for a newly completed level (idempotent per levelId),
   * permanently sets stage-completion facts (e.g. `w3_l2 -> energy_ledger_verified`), and executes:
   * 1. Pre-check policy stopConditions
   * 2. Due consequences (deterministic order, maxCascadeDepth = 4)
   * 3. Policy lifecycle review -> sunset transitions
   * 4. Post-check policy stopConditions (for facts created by due consequences)
   */
  public static advanceStoryTickAndProcess(
    saveData: GameSaveData,
    completedLevelId: string,
    consequencesById: Readonly<Record<string, ConsequenceDefinition>> = getV2ConsequencesById()
  ): StoryTickAdvanceBundle {
    // Stage-completion world facts (idempotent, permanent once completed)
    if (completedLevelId === 'w1_l2') {
      addFactUnique(saveData.worldState, 'golden_butterfly_seen');
    } else if (completedLevelId === 'w1_l3') {
      addFactUnique(saveData.worldState, 'question_box_broken');
    } else if (completedLevelId === 'w1_l4') {
      addFactUnique(saveData.worldState, 'shadow_seen');
    }
    const schedEntry = (V2_DATA.worldElementSchedule ?? []).find(
      (s) => s.levelId === completedLevelId
    );
    if (schedEntry?.setsFactOnComplete) {
      addFactUnique(saveData.worldState, schedEntry.setsFactOnComplete);
    }
    // Mother axis producer evaluated AFTER caller has applied w4_l4's knowledgeReward (+2)
    if (completedLevelId === 'w4_l4') {
      WorldStateSystem.evaluateMotherTruthAtW4L4(saveData);
    }

    const tickResult = ConsequenceScheduler.advanceStoryTickForLevel(
      saveData.worldState,
      completedLevelId
    );

    const stopTerminatedPolicyIds = PolicySystem.evaluateStopConditions(
      saveData.worldState.activePolicies,
      WorldStateSystem.buildEvalContext(saveData)
    );

    const consequenceReport = ConsequenceScheduler.processDueConsequences(
      saveData.worldState,
      consequencesById,
      () => WorldStateSystem.buildEvalContext(saveData),
      (def, _item, scheduleChild) => {
        const eff = def.effects;

        for (const fact of eff.factsSet ?? []) {
          addFactUnique(saveData.worldState, fact);
        }
        for (const fact of eff.factsClear ?? []) {
          removeFact(saveData.worldState, fact);
        }

        if (eff.regionDelta) {
          for (const [regionId, delta] of Object.entries(eff.regionDelta)) {
            const region = saveData.worldState.regions[regionId];
            if (!region) continue;
            if (typeof delta.stability === 'number') {
              region.stability = clamp(region.stability + delta.stability, 0, 100);
            }
            if (typeof delta.services === 'number') {
              region.services = clamp(region.services + delta.services, 0, 100);
            }
          }
        }

        if (eff.networkDelta) {
          const net = saveData.worldState.network;
          if (typeof eff.networkDelta.heartEfficiency === 'number') {
            net.heartEfficiency = clamp(net.heartEfficiency + eff.networkDelta.heartEfficiency, 0, 100);
          }
          if (typeof eff.networkDelta.solarisLoad === 'number') {
            net.solarisLoad = clamp(net.solarisLoad + eff.networkDelta.solarisLoad, 0, 100);
          }
          if (typeof eff.networkDelta.astralDrain === 'number') {
            net.astralDrain = clamp(net.astralDrain + eff.networkDelta.astralDrain, 0, 100);
          }
        }

        if (eff.policyTransition) {
          PolicySystem.transitionPolicy(
            saveData.worldState.activePolicies,
            eff.policyTransition.policyId,
            eff.policyTransition.to
          );
        }

        applyNarrativeDeltaInPlace(saveData.narrative, eff.narrativeDelta);

        for (const childId of eff.schedules ?? []) {
          scheduleChild(childId);
        }
      }
    );

    const policyTickResult = PolicySystem.processPolicyLifecycleTicks(
      saveData.worldState.activePolicies,
      saveData.worldState.storyTick
    );

    const postStopTerminated = PolicySystem.evaluateStopConditions(
      saveData.worldState.activePolicies,
      WorldStateSystem.buildEvalContext(saveData)
    );
    for (const id of postStopTerminated) {
      if (!stopTerminatedPolicyIds.includes(id)) {
        stopTerminatedPolicyIds.push(id);
      }
    }

    return {
      tickResult,
      stopTerminatedPolicyIds,
      consequenceReport,
      policyTickResult
    };
  }

  /**
   * Builds the 4-axis Epilogue Variants (`policy`, `archive`, `brothers`, `mother`)
   * deterministically from the current world/ledger state (fail-closed evaluation).
   */
  public static buildEpilogueVariants(
    ctx: ConditionEvalContext,
    definitions: readonly EpilogueVariantDefinition[] = getV2EpilogueVariants()
  ): EpilogueVariantItem[] {
    const selected: EpilogueVariantItem[] = [];

    for (const axis of EPILOGUE_AXIS_ORDER) {
      const match = definitions.find(
        (variant) => variant.axis === axis && evaluateCondition(variant.condition, ctx)
      );
      if (match) {
        selected.push({
          id: match.id,
          axis: match.axis,
          text: match.text
        });
      }
    }

    return selected;
  }
}
