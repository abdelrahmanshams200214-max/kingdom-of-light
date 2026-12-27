import type {
  ConsequenceDefinition,
  PendingConsequence,
  WorldState
} from '../../types/gameTypes';
import { evaluateCondition, type ConditionEvalContext } from './ConditionEvaluator';

export const MAX_CONSEQUENCE_CASCADE_DEPTH = 4;

/**
 * Deterministic ordering comparator:
 * 1. `dueStoryTick ASC`
 * 2. `priority DESC`
 * 3. `id ASC` (lexicographical code-unit order)
 */
export function comparePendingConsequences(
  a: PendingConsequence,
  b: PendingConsequence
): number {
  if (a.dueStoryTick !== b.dueStoryTick) {
    return a.dueStoryTick - b.dueStoryTick;
  }
  if (a.priority !== b.priority) {
    return b.priority - a.priority;
  }
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export interface AdvanceStoryTickResult {
  advanced: boolean;
  storyTick: number;
  levelId: string;
}

export interface ScheduleConsequenceOptions {
  sourceDecisionId?: string;
  cascadeDepth?: number;
}

export interface ConsequenceExecutionReport {
  executedIds: string[];
  skippedConditionIds: string[];
  blockedByCascadeCapIds: string[];
  maxDepthReached: number;
}

/**
 * Pure `storyTick`-driven consequence scheduler (ZERO `Date.now()` coupling).
 */
export class ConsequenceScheduler {
  /**
   * Advances `worldState.storyTick` by +1 strictly ONCE per unique completed `levelId`,
   * guarded by `worldState.storyTickAdvancedLevelIds` so replaying earlier stages
   * can never skip policy review or sunset timers.
   */
  public static advanceStoryTickForLevel(
    worldState: WorldState,
    levelId: string
  ): AdvanceStoryTickResult {
    const cleanId = levelId.trim();
    if (!cleanId) {
      return { advanced: false, storyTick: worldState.storyTick, levelId: cleanId };
    }
    if (worldState.storyTickAdvancedLevelIds.includes(cleanId)) {
      return { advanced: false, storyTick: worldState.storyTick, levelId: cleanId };
    }

    worldState.storyTickAdvancedLevelIds.push(cleanId);
    worldState.storyTick = Math.max(0, Math.floor(worldState.storyTick)) + 1;

    return {
      advanced: true,
      storyTick: worldState.storyTick,
      levelId: cleanId
    };
  }

  /**
   * Schedules a consequence deterministically.
   * - Idempotent: ignores any ID already present in `pendingConsequences` or `completedConsequenceIds`.
   * - Enforces `cascadeDepth <= MAX_CONSEQUENCE_CASCADE_DEPTH` (4).
   * - Maintains deterministic order (`dueStoryTick ASC, priority DESC, id ASC`).
   */
  public static schedule(
    worldState: WorldState,
    consequenceId: string,
    dueOffsetStoryTicks: number,
    priority: number,
    options: ScheduleConsequenceOptions = {}
  ): boolean {
    const cleanId = consequenceId.trim();
    if (!cleanId) return false;

    const cascadeDepth = Math.max(0, Math.floor(options.cascadeDepth ?? 0));
    if (cascadeDepth > MAX_CONSEQUENCE_CASCADE_DEPTH) {
      return false;
    }

    if (
      worldState.completedConsequenceIds.includes(cleanId) ||
      worldState.pendingConsequences.some((p) => p.id === cleanId)
    ) {
      return false;
    }

    const offset = Math.max(0, Math.floor(dueOffsetStoryTicks));
    const entry: PendingConsequence = {
      id: cleanId,
      dueStoryTick: Math.max(0, Math.floor(worldState.storyTick)) + offset,
      priority: Math.floor(priority),
      cascadeDepth,
      ...(options.sourceDecisionId ? { sourceDecisionId: options.sourceDecisionId } : {})
    };

    worldState.pendingConsequences.push(entry);
    worldState.pendingConsequences.sort(comparePendingConsequences);
    return true;
  }

  /**
   * Processes all due consequences (`dueStoryTick <= worldState.storyTick`) in exact deterministic order.
   * Enforces `MAX_CONSEQUENCE_CASCADE_DEPTH` (4) if executing a consequence schedules immediate follow-ups.
   */
  public static processDueConsequences(
    worldState: WorldState,
    definitionsById: Readonly<Record<string, ConsequenceDefinition>>,
    getEvalContext: () => ConditionEvalContext,
    applyEffects: (
      def: ConsequenceDefinition,
      item: PendingConsequence,
      scheduleChild: (childId: string) => boolean
    ) => void
  ): ConsequenceExecutionReport {
    const executedIds: string[] = [];
    const skippedConditionIds: string[] = [];
    const blockedByCascadeCapIds: string[] = [];
    let maxDepthReached = 0;

    // Loop cleanly for due waves up to MAX_CONSEQUENCE_CASCADE_DEPTH
    let safetyIterations = 0;
    const maxLoopGuard = 128;

    while (safetyIterations < maxLoopGuard) {
      safetyIterations += 1;
      worldState.pendingConsequences.sort(comparePendingConsequences);

      const nextIndex = worldState.pendingConsequences.findIndex(
        (item) => item.dueStoryTick <= worldState.storyTick
      );
      if (nextIndex < 0) {
        break;
      }

      const [item] = worldState.pendingConsequences.splice(nextIndex, 1);

      if (worldState.completedConsequenceIds.includes(item.id)) {
        continue;
      }

      if (item.cascadeDepth > MAX_CONSEQUENCE_CASCADE_DEPTH) {
        blockedByCascadeCapIds.push(item.id);
        worldState.completedConsequenceIds.push(item.id);
        continue;
      }

      const def = definitionsById[item.id];
      if (!def) {
        skippedConditionIds.push(item.id);
        worldState.completedConsequenceIds.push(item.id);
        continue;
      }

      const ctx = getEvalContext();
      if (!evaluateCondition(def.condition, ctx)) {
        skippedConditionIds.push(item.id);
        worldState.completedConsequenceIds.push(item.id);
        continue;
      }

      worldState.completedConsequenceIds.push(item.id);
      executedIds.push(item.id);
      if (item.cascadeDepth > maxDepthReached) {
        maxDepthReached = item.cascadeDepth;
      }

      const scheduleChild = (childId: string): boolean => {
        const childDef = definitionsById[childId];
        if (!childDef) return false;
        const nextDepth = item.cascadeDepth + 1;
        if (nextDepth > MAX_CONSEQUENCE_CASCADE_DEPTH) {
          blockedByCascadeCapIds.push(childId);
          return false;
        }
        return ConsequenceScheduler.schedule(
          worldState,
          childDef.id,
          childDef.dueOffsetStoryTicks,
          childDef.priority,
          {
            sourceDecisionId: item.sourceDecisionId,
            cascadeDepth: nextDepth
          }
        );
      };

      applyEffects(def, item, scheduleChild);
    }

    worldState.pendingConsequences.sort(comparePendingConsequences);

    return {
      executedIds,
      skippedConditionIds,
      blockedByCascadeCapIds,
      maxDepthReached
    };
  }
}
