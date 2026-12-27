import type {
  ConditionCounterKey,
  ConditionNode,
  ConditionOp,
  ConditionStatKey,
  DecisionLedgerEntry,
  EvidenceStatus,
  NarrativeState,
  PolicyStatus,
  PositiveEvidenceStatus,
  SpellLogEntry,
  WorldState
} from '../../types/gameTypes';

/**
 * Tri-state fail-closed internal evaluation result.
 * - `true`: condition strictly satisfied
 * - `false`: condition validly evaluated to false
 * - `'invalid'`: malformed node, unknown type, missing required context, or maxDepth exceeded
 *
 * Security invariants:
 * - Pure declarative AST evaluation (no dynamic script execution)
 * - `not('invalid') === 'invalid'` (never flips an invalid subtree into `true`!)
 * - Any `'invalid'` inside `all` or `any` propagates as `'invalid'` (never collapses to `true`!)
 * - Public boolean gate returns `evalResult === true` strictly.
 */
export type ConditionEvalTriState = true | false | 'invalid';

export const CONDITION_EVALUATOR_MAX_DEPTH = 16;

/**
 * Non-linear positive evidence hierarchy.
 * CRITICAL: `contested` and `discredited` are intentionally omitted and ALWAYS return `false`
 * for `EVIDENCE_AT_LEAST` queries.
 */
export const POSITIVE_EVIDENCE_RANK: Partial<Record<EvidenceStatus, number>> = {
  rumor: 1,
  single_source: 2,
  corroborated: 3,
  verified: 4
};

export const VALID_EVIDENCE_STATUSES: ReadonlySet<EvidenceStatus> = new Set<EvidenceStatus>([
  'rumor',
  'single_source',
  'corroborated',
  'verified',
  'contested',
  'discredited'
]);

export const VALID_POSITIVE_EVIDENCE_STATUSES: ReadonlySet<PositiveEvidenceStatus> =
  new Set<PositiveEvidenceStatus>(['rumor', 'single_source', 'corroborated', 'verified']);

export const VALID_POLICY_STATUSES: ReadonlySet<PolicyStatus> = new Set<PolicyStatus>([
  'proposed',
  'active',
  'under_review',
  'amended',
  'suspended',
  'expired',
  'terminated',
  'breached'
]);

const VALID_OPS: ReadonlySet<ConditionOp> = new Set<ConditionOp>(['gte', 'lte', 'gt', 'lt', 'eq']);

const VALID_STAT_KEYS: ReadonlySet<ConditionStatKey> = new Set<ConditionStatKey>([
  'knowledge',
  'sanity',
  'soul',
  'deaths',
  'mercyChoices',
  'leaveChoices'
]);

const VALID_COUNTER_KEYS: ReadonlySet<ConditionCounterKey> = new Set<ConditionCounterKey>([
  'mercyChoices',
  'leaveChoices'
]);

export interface ConditionEvalContext {
  worldState: Pick<WorldState, 'facts' | 'activePolicies' | 'evidence' | 'companionsPresent'>;
  decisionLedger?: readonly DecisionLedgerEntry[];
  chapterChoicesMade?: Readonly<Record<string, string>>;
  narrative?: Readonly<NarrativeState>;
  spellLog?: Readonly<Record<string, SpellLogEntry>>;
  levelIdAliases?: Readonly<Record<string, string>>;
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function compareNumbers(left: number, op: ConditionOp, right: number): boolean {
  switch (op) {
    case 'gte':
      return left >= right;
    case 'lte':
      return left <= right;
    case 'gt':
      return left > right;
    case 'lt':
      return left < right;
    case 'eq':
      return left === right;
  }
}

function resolveCanonicalDecisionKey(
  id: string,
  aliases?: Readonly<Record<string, string>>
): string {
  if (!aliases) return id;
  return aliases[id] ?? id;
}

function isDecisionChosen(
  decisionId: string,
  choiceId: string | undefined,
  ctx: ConditionEvalContext
): boolean {
  const canonicalTarget = resolveCanonicalDecisionKey(decisionId, ctx.levelIdAliases);

  if (ctx.decisionLedger && ctx.decisionLedger.length > 0) {
    // Check latest entry for this decisionId (canonical or aliased)
    for (let i = ctx.decisionLedger.length - 1; i >= 0; i--) {
      const entry = ctx.decisionLedger[i];
      const entryCanonical = resolveCanonicalDecisionKey(entry.decisionId, ctx.levelIdAliases);
      if (entryCanonical === canonicalTarget || entry.decisionId === decisionId) {
        return choiceId === undefined ? true : entry.choiceId === choiceId;
      }
    }
  }

  if (ctx.chapterChoicesMade) {
    for (const [lvlKey, chosen] of Object.entries(ctx.chapterChoicesMade)) {
      const mapped = resolveCanonicalDecisionKey(lvlKey, ctx.levelIdAliases);
      if (lvlKey === decisionId || mapped === canonicalTarget) {
        return choiceId === undefined ? Boolean(chosen) : chosen === choiceId;
      }
    }
  }

  return false;
}

/**
 * Evaluates a ConditionNode strictly with tri-state fail-closed semantics (`true | false | 'invalid'`).
 */
export function evaluateConditionTriState(
  node: unknown,
  ctx: ConditionEvalContext,
  depth = 0,
  maxDepth = CONDITION_EVALUATOR_MAX_DEPTH
): ConditionEvalTriState {
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || depth > maxDepth) {
    return 'invalid';
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    return 'invalid';
  }

  const raw = node as Record<string, unknown>;
  if (typeof raw.type !== 'string') {
    return 'invalid';
  }

  const typed = node as ConditionNode;

  switch (typed.type) {
    case 'ALWAYS':
      return true;

    case 'FACT_PRESENT': {
      if (!isNonEmptyString(raw.factId)) return 'invalid';
      return Array.isArray(ctx.worldState?.facts) && ctx.worldState.facts.includes(raw.factId);
    }

    case 'FACT_ABSENT': {
      if (!isNonEmptyString(raw.factId)) return 'invalid';
      return !Array.isArray(ctx.worldState?.facts) || !ctx.worldState.facts.includes(raw.factId);
    }

    case 'DECISION_CHOSEN': {
      if (!isNonEmptyString(raw.decisionId)) return 'invalid';
      if (raw.choiceId !== undefined && !isNonEmptyString(raw.choiceId)) return 'invalid';
      return isDecisionChosen(raw.decisionId, raw.choiceId as string | undefined, ctx);
    }

    case 'POLICY_STATUS': {
      if (!isNonEmptyString(raw.policyId)) return 'invalid';
      if (typeof raw.status !== 'string' || !VALID_POLICY_STATUSES.has(raw.status as PolicyStatus)) {
        return 'invalid';
      }
      const policies = ctx.worldState?.activePolicies;
      if (!Array.isArray(policies)) return false;
      return policies.some((p) => p.policyId === raw.policyId && p.status === raw.status);
    }

    case 'COMPANION_PRESENT': {
      if (!isNonEmptyString(raw.companionId)) return 'invalid';
      const companions = ctx.worldState?.companionsPresent;
      return Array.isArray(companions) && companions.includes(raw.companionId);
    }

    case 'SPELL_DISCOVERED': {
      if (!isNonEmptyString(raw.ruleId)) return 'invalid';
      const entry = ctx.spellLog?.[raw.ruleId];
      return Boolean(entry && typeof entry.count === 'number' && entry.count > 0);
    }

    case 'EVIDENCE_STATUS': {
      if (!isNonEmptyString(raw.evidenceId)) return 'invalid';
      if (
        typeof raw.status !== 'string' ||
        !VALID_EVIDENCE_STATUSES.has(raw.status as EvidenceStatus)
      ) {
        return 'invalid';
      }
      const records = ctx.worldState?.evidence;
      if (!Array.isArray(records)) return false;
      const found = records.find((e) => e.evidenceId === raw.evidenceId);
      return found ? found.status === raw.status : false;
    }

    case 'EVIDENCE_AT_LEAST': {
      if (!isNonEmptyString(raw.evidenceId)) return 'invalid';
      if (
        typeof raw.status !== 'string' ||
        !VALID_POSITIVE_EVIDENCE_STATUSES.has(raw.status as PositiveEvidenceStatus)
      ) {
        return 'invalid';
      }
      const requiredRank = POSITIVE_EVIDENCE_RANK[raw.status as PositiveEvidenceStatus];
      if (requiredRank === undefined) return 'invalid';

      const records = ctx.worldState?.evidence;
      if (!Array.isArray(records)) return false;
      const found = records.find((e) => e.evidenceId === raw.evidenceId);
      if (!found) return false;

      // Non-linear guard: `contested` and `discredited` have NO positive rank and ALWAYS return false!
      const actualRank = POSITIVE_EVIDENCE_RANK[found.status];
      if (actualRank === undefined) {
        return false;
      }
      return actualRank >= requiredRank;
    }

    case 'STAT_COMPARE': {
      if (
        typeof raw.stat !== 'string' ||
        !VALID_STAT_KEYS.has(raw.stat as ConditionStatKey) ||
        typeof raw.op !== 'string' ||
        !VALID_OPS.has(raw.op as ConditionOp) ||
        typeof raw.value !== 'number' ||
        !Number.isFinite(raw.value)
      ) {
        return 'invalid';
      }
      if (!ctx.narrative) return 'invalid';
      const actual = ctx.narrative[raw.stat as ConditionStatKey];
      if (typeof actual !== 'number' || !Number.isFinite(actual)) return 'invalid';
      return compareNumbers(actual, raw.op as ConditionOp, raw.value);
    }

    case 'COMPARE_COUNTERS': {
      if (
        typeof raw.left !== 'string' ||
        !VALID_COUNTER_KEYS.has(raw.left as ConditionCounterKey) ||
        typeof raw.right !== 'string' ||
        !VALID_COUNTER_KEYS.has(raw.right as ConditionCounterKey) ||
        typeof raw.op !== 'string' ||
        !VALID_OPS.has(raw.op as ConditionOp)
      ) {
        return 'invalid';
      }
      if (!ctx.narrative) return 'invalid';
      const leftVal = ctx.narrative[raw.left as ConditionCounterKey];
      const rightVal = ctx.narrative[raw.right as ConditionCounterKey];
      if (
        typeof leftVal !== 'number' ||
        !Number.isFinite(leftVal) ||
        typeof rightVal !== 'number' ||
        !Number.isFinite(rightVal)
      ) {
        return 'invalid';
      }
      return compareNumbers(leftVal, raw.op as ConditionOp, rightVal);
    }

    case 'not': {
      if (raw.condition === undefined || raw.condition === null) {
        return 'invalid';
      }
      const inner = evaluateConditionTriState(raw.condition, ctx, depth + 1, maxDepth);
      if (inner === 'invalid') {
        return 'invalid'; // Strict fail-closed: NEVER flips 'invalid' to true!
      }
      return !inner;
    }

    case 'all': {
      if (!Array.isArray(raw.conditions)) {
        return 'invalid';
      }
      let allTrue = true;
      for (const child of raw.conditions) {
        const res = evaluateConditionTriState(child, ctx, depth + 1, maxDepth);
        if (res === 'invalid') {
          return 'invalid'; // Strict propagation: invalid never masked by false
        }
        if (res === false) {
          allTrue = false;
        }
      }
      return allTrue;
    }

    case 'any': {
      if (!Array.isArray(raw.conditions)) {
        return 'invalid';
      }
      let anyTrue = false;
      for (const child of raw.conditions) {
        const res = evaluateConditionTriState(child, ctx, depth + 1, maxDepth);
        if (res === 'invalid') {
          return 'invalid'; // Strict propagation: invalid NEVER collapses to true!
        }
        if (res === true) {
          anyTrue = true;
        }
      }
      return anyTrue;
    }

    default:
      return 'invalid';
  }
}

/**
 * Final strict boolean gate: returns `true` ONLY when tri-state evaluation returns `true`.
 * Both `false` and `'invalid'` collapse strictly to `false`.
 */
export function evaluateCondition(
  node: unknown,
  ctx: ConditionEvalContext,
  maxDepth = CONDITION_EVALUATOR_MAX_DEPTH
): boolean {
  return evaluateConditionTriState(node, ctx, 0, maxDepth) === true;
}
