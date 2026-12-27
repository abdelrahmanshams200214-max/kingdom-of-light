import type {
  PolicyStatus,
  PolicyTemplate,
  TemporaryPolicy
} from '../../types/gameTypes';
import { evaluateCondition, type ConditionEvalContext } from './ConditionEvaluator';

/**
 * Strict finite state transition table for temporary emergency policies.
 * Terminal states (`expired`, `terminated`, `breached`) can NEVER revert back to `active` or `under_review`.
 */
export const ALLOWED_POLICY_TRANSITIONS: Readonly<Record<PolicyStatus, readonly PolicyStatus[]>> = {
  proposed: ['active', 'terminated'],
  active: ['under_review', 'amended', 'suspended', 'expired', 'terminated', 'breached'],
  under_review: ['active', 'amended', 'suspended', 'expired', 'terminated', 'breached'],
  amended: ['under_review', 'suspended', 'expired', 'terminated', 'breached'],
  suspended: ['under_review', 'terminated', 'expired'],
  expired: [],
  terminated: [],
  breached: []
};

export const TERMINAL_POLICY_STATUSES: ReadonlySet<PolicyStatus> = new Set<PolicyStatus>([
  'expired',
  'terminated',
  'breached'
]);

export function isTerminalPolicyStatus(status: PolicyStatus): boolean {
  return TERMINAL_POLICY_STATUSES.has(status);
}

export function canTransitionPolicy(from: PolicyStatus, to: PolicyStatus): boolean {
  const allowed = ALLOWED_POLICY_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export interface PolicyTransitionResult {
  ok: boolean;
  policyId: string;
  from?: PolicyStatus;
  to: PolicyStatus;
  reason?: 'not_found' | 'invalid_policy_transition';
}

export interface PolicyActivationResult {
  policy: TemporaryPolicy;
  terminatedConflictingIds: string[];
}

export interface PolicyTickResult {
  reviewedIds: string[];
  expiredIds: string[];
}

export class PolicySystem {
  /**
   * Transitions a policy only along `ALLOWED_POLICY_TRANSITIONS`.
   * Rejects any reverse transition from `expired`, `terminated`, or `breached`.
   */
  public static transitionPolicy(
    policies: TemporaryPolicy[],
    policyId: string,
    to: PolicyStatus
  ): PolicyTransitionResult {
    const policy = policies.find((p) => p.policyId === policyId);
    if (!policy) {
      return { ok: false, policyId, to, reason: 'not_found' };
    }
    const from = policy.status;
    if (!canTransitionPolicy(from, to)) {
      return { ok: false, policyId, from, to, reason: 'invalid_policy_transition' };
    }
    policy.status = to;
    return { ok: true, policyId, from, to };
  }

  /**
   * Terminates any non-terminal policies that overlap any region in `affectedRegions`.
   * Used both when activating a replacement policy and when switching a regional decision.
   */
  public static terminateConflictingPoliciesForRegions(
    policies: TemporaryPolicy[],
    affectedRegions: readonly string[],
    excludePolicyId?: string
  ): string[] {
    if (affectedRegions.length === 0) return [];
    const regionSet = new Set<string>(affectedRegions);
    const terminatedIds: string[] = [];

    for (const policy of policies) {
      if (excludePolicyId && policy.policyId === excludePolicyId) continue;
      if (isTerminalPolicyStatus(policy.status)) continue;

      const overlaps = policy.affectedRegions.some((r) => regionSet.has(r));
      if (overlaps && canTransitionPolicy(policy.status, 'terminated')) {
        policy.status = 'terminated';
        terminatedIds.push(policy.policyId);
      }
    }

    return terminatedIds;
  }

  /**
   * Activates a TemporaryPolicy from a schema PolicyTemplate:
   * - Converts relative `reviewOffsetStoryTicks` & `sunsetOffsetStoryTicks` to absolute storyTicks
   * - Strictly enforces `autoRenew: false`
   * - Terminates conflicting non-terminal policies affecting overlapping regions
   */
  public static activatePolicyFromTemplate(
    policies: TemporaryPolicy[],
    template: PolicyTemplate,
    currentStoryTick: number
  ): PolicyActivationResult {
    const cleanTick = Math.max(0, Math.floor(currentStoryTick));
    const reviewOffset = Math.max(1, Math.floor(template.reviewOffsetStoryTicks));
    const sunsetOffset = Math.max(reviewOffset, Math.floor(template.sunsetOffsetStoryTicks));

    const terminatedConflictingIds = PolicySystem.terminateConflictingPoliciesForRegions(
      policies,
      template.affectedRegions
    );

    const newPolicy: TemporaryPolicy = {
      policyId: template.policyId,
      sourceDecisionId: template.sourceDecisionId,
      purpose: template.purpose,
      affectedRegions: [...template.affectedRegions],
      startStoryTick: cleanTick,
      reviewStoryTick: cleanTick + reviewOffset,
      sunsetStoryTick: cleanTick + sunsetOffset,
      mitigations: [...template.mitigations],
      ...(template.alternativePlanId ? { alternativePlanId: template.alternativePlanId } : {}),
      oversightActor: template.oversightActor,
      stopConditions: JSON.parse(JSON.stringify(template.stopConditions ?? [])),
      autoRenew: false,
      status: 'active'
    };

    // Replace non-active old record with same policyId only if already terminal? Keep history by replacing existing entry with same ID only if identical, otherwise push!
    const existingIdx = policies.findIndex(
      (p) => p.policyId === newPolicy.policyId && !isTerminalPolicyStatus(p.status)
    );
    if (existingIdx >= 0) {
      policies[existingIdx].status = 'terminated';
      if (!terminatedConflictingIds.includes(newPolicy.policyId)) {
        terminatedConflictingIds.push(newPolicy.policyId);
      }
    }

    policies.push(newPolicy);
    return { policy: newPolicy, terminatedConflictingIds };
  }

  /**
   * Evaluates every active/non-terminal policy's `stopConditions: ConditionNode[]`.
   * Any satisfied stop condition immediately terminates the policy (fail-closed evaluation).
   */
  public static evaluateStopConditions(
    policies: TemporaryPolicy[],
    evalCtx: ConditionEvalContext
  ): string[] {
    const terminatedIds: string[] = [];

    for (const policy of policies) {
      if (isTerminalPolicyStatus(policy.status)) continue;
      if (!Array.isArray(policy.stopConditions) || policy.stopConditions.length === 0) continue;

      const shouldStop = policy.stopConditions.some((cond) => evaluateCondition(cond, evalCtx));
      if (shouldStop && canTransitionPolicy(policy.status, 'terminated')) {
        policy.status = 'terminated';
        terminatedIds.push(policy.policyId);
      }
    }

    return terminatedIds;
  }

  /**
   * Advances policy review & sunset lifecycle based strictly on `storyTick` (never wall clock).
   * Explicitly handles multi-tick jumps across BOTH `reviewStoryTick` and `sunsetStoryTick`:
   * review always executes before expiration, and `autoRenew` is strictly `false`.
   */
  public static processPolicyLifecycleTicks(
    policies: TemporaryPolicy[],
    currentStoryTick: number
  ): PolicyTickResult {
    const reviewedIds: string[] = [];
    const expiredIds: string[] = [];

    for (const policy of policies) {
      if (isTerminalPolicyStatus(policy.status)) continue;

      // Step 1: Review precedes sunset even if storyTick jumped past both in one step
      if (
        policy.status === 'active' &&
        currentStoryTick >= policy.reviewStoryTick &&
        canTransitionPolicy(policy.status, 'under_review')
      ) {
        policy.status = 'under_review';
        reviewedIds.push(policy.policyId);
      }

      // Step 2: Sunset expiration (autoRenew is strictly false)
      if (
        currentStoryTick >= policy.sunsetStoryTick &&
        canTransitionPolicy(policy.status, 'expired')
      ) {
        policy.status = 'expired';
        expiredIds.push(policy.policyId);
      }
    }

    return { reviewedIds, expiredIds };
  }
}
