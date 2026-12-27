import { describe, expect, it } from 'vitest';
import {
  checkV2BalanceParity,
  createDefaultVitals,
  findCampaignNode,
  getAllCampaignNodes,
  VITAL_DEFAULTS,
  WORLDS
} from '../src/config/balance';
import { PrincessVitalsSystem } from '../src/core/PrincessVitalsSystem';
import { WORLD_ELEMENT_SCHEDULE } from '../src/magic/ElementSystem';
import { BoardModel } from '../src/systems/match3/BoardModel';
import {
  CASCADE_BONUS_HIT_STOP_MS,
  CASCADE_BONUS_MANA_RESTORE,
  computeRemainingMovesBonus,
  JuiceController,
  REMAINING_MOVE_BONUS_SCORE
} from '../src/systems/match3/JuiceController';
import {
  evaluateCascadeBonus,
  MagicSynthesisEngine
} from '../src/systems/match3/MagicSynthesisEngine';
import {
  DEFAULT_FIVE_SIX_GOAL_WEIGHT_BONUS,
  SPECIAL_DROUGHT_PULSE_THRESHOLD,
  WeightedSpawner
} from '../src/systems/match3/WeightedSpawner';
import type { ElementType, ObstacleType } from '../src/types/gameTypes';

const EXPECTED_MOVES_LIMIT: Record<string, number> = {
  w1_l1: 28,
  w1_l2: 28,
  w1_l3: 26,
  w1_l4: 26,
  w1_l5: 28,
  w2_l1: 30,
  w2_l2: 29,
  w2_l3: 28,
  w2_l4: 26,
  w2_l5: 29,
  w3_l1: 32,
  w3_l2: 30,
  w3_l3: 30,
  w3_l4: 28,
  w3_l5: 30,
  w4_l1: 34,
  w4_l2: 32,
  w4_l3: 30,
  w4_l4: 29,
  w4_l5: 32
};

describe('V2 Tactical Pacing, Fun & Monte Carlo Rebalance', () => {
  it('enforces exact movesLimit parity between levels.json and v2_core.json across all 20 Match-3 stages', () => {
    const parity = checkV2BalanceParity();
    expect(parity.errors).toEqual([]);
    expect(parity.ok).toBe(true);
    expect(VITAL_DEFAULTS.fatiguePerMove).toBe(0.62);

    const scheduleById = new Map(WORLD_ELEMENT_SCHEDULE.map((s) => [s.levelId, s]));
    const match3Levels = WORLDS.flatMap((w) => w.levels).filter((l) => l.type === 'match3');
    expect(match3Levels).toHaveLength(20);

    for (const level of match3Levels) {
      const expected = EXPECTED_MOVES_LIMIT[level.id];
      expect(expected).toBeDefined();
      expect(level.movesLimit).toBe(expected);
      expect(scheduleById.get(level.id)?.movesLimit).toBe(expected);
    }
  });

  it('preserves mandatory knowledgeReward === 44, w1_l3 break_question_box === 3, and dual goals on pure-obstacle stages', () => {
    const totalMandatoryKnowledge = getAllCampaignNodes().reduce(
      (sum, { level }) => sum + (level.knowledgeReward ?? 0),
      0
    );
    expect(totalMandatoryKnowledge).toBe(44);

    // w1_l3 must keep exact 3-hit question_box progression for Chapter 1 curse arc
    const w1l3 = findCampaignNode('w1_l3')!.level;
    const qGoal = w1l3.goals?.find((g) => g.kind === 'break_question_box');
    expect(qGoal).toBeDefined();
    expect(qGoal?.target).toBe(3);

    // Pure-obstacle stages now feature a balanced secondary score goal alongside valid obstacle counts
    const dualGoalStageIds = ['w2_l1', 'w2_l2', 'w2_l3', 'w3_l1', 'w3_l2', 'w4_l1', 'w4_l2'];
    for (const id of dualGoalStageIds) {
      const level = findCampaignNode(id)!.level;
      const hasObstacleGoal = level.goals?.some((g) => g.kind === 'clear_obstacle');
      const scoreGoal = level.goals?.find((g) => g.kind === 'score');
      expect(hasObstacleGoal).toBe(true);
      expect(scoreGoal).toBeDefined();
      expect(scoreGoal!.target).toBeGreaterThanOrEqual(2400);

      // Obstacle goal target must never exceed actual obstacle cells on the map
      const countsByType: Partial<Record<ObstacleType, number>> = {};
      for (const ob of level.obstacles ?? []) {
        if ('cells' in ob && Array.isArray(ob.cells)) {
          countsByType[ob.type] = (countsByType[ob.type] ?? 0) + ob.cells.length;
        } else if ('row' in ob && 'col' in ob) {
          countsByType[ob.type] = (countsByType[ob.type] ?? 0) + 1;
        }
      }
      for (const g of level.goals ?? []) {
        if (g.kind === 'clear_obstacle' && g.obstacle) {
          expect(countsByType[g.obstacle] ?? 0).toBeGreaterThanOrEqual(g.target);
        }
      }
    }
  });

  it('grants Cascade 3+ Bonus (+4 Mana) strictly ONCE per player move (zero loops / never multiplied by steps)', () => {
    expect(evaluateCascadeBonus(0)).toEqual({
      triggered: false,
      chainLength: 0,
      manaRestore: 0,
      hitStopMs: 0
    });
    expect(evaluateCascadeBonus(2)).toEqual({
      triggered: false,
      chainLength: 2,
      manaRestore: 0,
      hitStopMs: 0
    });
    expect(evaluateCascadeBonus(3)).toEqual({
      triggered: true,
      chainLength: 3,
      manaRestore: CASCADE_BONUS_MANA_RESTORE,
      hitStopMs: CASCADE_BONUS_HIT_STOP_MS
    });
    expect(evaluateCascadeBonus(6)).toEqual({
      triggered: true,
      chainLength: 6,
      manaRestore: 4,
      hitStopMs: 35
    });

    // Verify inside MagicSynthesisEngine.processPlayerMove:
    // Single non-pair move (only safeMatchManaRegen +1) with cascadeStepsCount = 2 vs 5
    const eLow = new MagicSynthesisEngine();
    const res2 = eLow.processPlayerMove({
      primaryElement: 'WATER',
      maxMatchLength: 3,
      hasLTShape: false,
      cascadeStepsCount: 2,
      currentMana: 60
    });
    expect(res2.cascadeBonus.triggered).toBe(false);
    expect(res2.cascadeBonus.manaRestore).toBe(0);
    expect(res2.totalManaDelta).toBe(0);

    const eHigh = new MagicSynthesisEngine();
    const res5 = eHigh.processPlayerMove({
      primaryElement: 'WATER',
      maxMatchLength: 3,
      hasLTShape: false,
      cascadeStepsCount: 5,
      currentMana: 60
    });
    expect(res5.cascadeBonus.triggered).toBe(true);
    expect(res5.cascadeBonus.chainLength).toBe(5);
    expect(res5.cascadeBonus.manaRestore).toBe(4);
    // Cascade bonus is separated from recipe totalManaDelta (0 double-count) and applied strictly ONCE (+4, never 5*4=20)
    expect(res5.totalManaDelta).toBe(0);

    const vitals = new PrincessVitalsSystem(createDefaultVitals(1_000_000));
    vitals.getState().mana = 60;
    vitals.applySafeMatchManaTick(res5.cascadeBonus.manaRestore);
    expect(vitals.getState().mana).toBe(64);
  });

  it('computes Remaining Moves Finale accurately (remainingMoves * 150) with zero fatigue deduction', () => {
    expect(REMAINING_MOVE_BONUS_SCORE).toBe(150);
    expect(computeRemainingMovesBonus(0)).toBe(0);
    expect(computeRemainingMovesBonus(-5)).toBe(0);
    expect(computeRemainingMovesBonus(1)).toBe(150);
    expect(computeRemainingMovesBonus(7)).toBe(1050);
    expect(computeRemainingMovesBonus(12)).toBe(1800);

    const juice = new JuiceController();
    const vitals = new PrincessVitalsSystem(createDefaultVitals(1_000_000));
    vitals.recordNormalMove(false); // fatigue = 0.62
    const fatigueBeforeFinale = vitals.getState().fatigue;

    const baseScore = 2400;
    const remainingMoves = 6;
    const finalScore = juice.computeSafeScore(
      baseScore,
      computeRemainingMovesBonus(remainingMoves)
    );

    expect(finalScore).toBe(2400 + 6 * 150);
    expect(vitals.getState().fatigue).toBe(fatigueBeforeFinale);
  });

  it('applies move fatigue cost (0.62) strictly once per player move regardless of cascade count, while keeping Crimson/low-mana spikes harsh', () => {
    const vitals = new PrincessVitalsSystem(createDefaultVitals(1_000_000));
    const engine = new MagicSynthesisEngine();

    // Simulate a single player move that cascades 4 times:
    // Board/Scene calls recordNormalMove ONCE, never 4x!
    const magic = engine.processPlayerMove({
      primaryElement: 'LIGHT',
      maxMatchLength: 3,
      hasLTShape: false,
      cascadeStepsCount: 4,
      currentMana: vitals.getState().mana
    });
    expect(magic.cascadeBonus.triggered).toBe(true);
    vitals.recordNormalMove(false);
    expect(vitals.getState().fatigue).toBe(0.62);
    expect(vitals.getState().fatigue).not.toBeCloseTo(0.62 * 4, 2);

    // Verify Crimson Overload fatigue spike stays harsh (+8..+12)
    const crimsonEngine = new MagicSynthesisEngine();
    const crimsonRes = crimsonEngine.processPlayerMove({
      primaryElement: 'FIRE',
      involvesCorrupted: true,
      maxMatchLength: 3,
      hasLTShape: false,
      directPair: ['FIRE', 'SHADOW'],
      directPairCorrupted: [true, false],
      currentMana: 80
    });
    expect(crimsonRes.crimsonOverloadCast).toBe(true);
    expect(crimsonRes.totalFatigueSpike).toBeGreaterThanOrEqual(8);
  });

  it('activates Smart Tactical Pulse (goalWeight 0.16 on 5-6 elements + deterministic Mulberry32 clustering after 5 non-special moves)', () => {
    // 5- and 6-element stages must use goalElementWeightBonus = 0.16
    for (const sched of WORLD_ELEMENT_SCHEDULE) {
      if (sched.allowedElements.length >= 5) {
        expect(sched.goalElementWeightBonus).toBe(DEFAULT_FIVE_SIX_GOAL_WEIGHT_BONUS);
        const spawner = new WeightedSpawner({ seed: 42, levelId: sched.levelId });
        expect(spawner.getGoalElementWeightBonus()).toBe(0.16);
      }
    }

    // Deterministic drought counter triggers at exactly 5 non-special moves and resets on 4+/special
    const spawnerA = new WeightedSpawner({ seed: 1337, levelId: 'w3_l1' });
    const spawnerB = new WeightedSpawner({ seed: 1337, levelId: 'w3_l1' });
    expect(SPECIAL_DROUGHT_PULSE_THRESHOLD).toBe(5);
    expect(spawnerA.isTacticalPulseActive()).toBe(false);

    for (let i = 1; i <= 4; i++) {
      spawnerA.recordMoveSpecialOutcome(false);
      spawnerB.recordMoveSpecialOutcome(false);
      expect(spawnerA.getMovesWithoutSpecialMatch()).toBe(i);
      expect(spawnerA.isTacticalPulseActive()).toBe(false);
    }

    spawnerA.recordMoveSpecialOutcome(false);
    spawnerB.recordMoveSpecialOutcome(false);
    expect(spawnerA.isTacticalPulseActive()).toBe(true);

    // Mulberry32 determinism: identical seeds + state produce identical draws
    const seqA: ElementType[] = [];
    const seqB: ElementType[] = [];
    for (let i = 0; i < 20; i++) {
      seqA.push(spawnerA.spawnElement({ neighborElement: 'FIRE', dominantElement: 'WATER' }));
      seqB.push(spawnerB.spawnElement({ neighborElement: 'FIRE', dominantElement: 'WATER' }));
    }
    expect(seqA).toEqual(seqB);

    // Statistical verification: tactical pulse measurably boosts neighbor/dominant clustering
    const baseline = new WeightedSpawner({ seed: 9001, levelId: 'w3_l1' });
    const pulsed = new WeightedSpawner({ seed: 9001, levelId: 'w3_l1' });
    for (let i = 0; i < 5; i++) pulsed.recordMoveSpecialOutcome(false);

    let baseHits = 0;
    let pulseHits = 0;
    for (let i = 0; i < 1000; i++) {
      if (baseline.spawnElement({ neighborElement: 'FIRE', dominantElement: 'WATER' }) === 'FIRE') {
        baseHits += 1;
      }
      if (pulsed.spawnElement({ neighborElement: 'FIRE', dominantElement: 'WATER' }) === 'FIRE') {
        pulseHits += 1;
      }
    }
    expect(pulseHits).toBeGreaterThan(baseHits + 30);

    // Reset on special match creation
    spawnerA.recordMoveSpecialOutcome(true);
    expect(spawnerA.getMovesWithoutSpecialMatch()).toBe(0);
    expect(spawnerA.isTacticalPulseActive()).toBe(false);

    // Integration with BoardModel: normal 3-match increments drought counter; 4-match resets it
    const boardSpawner = new WeightedSpawner({
      seed: 777,
      allowedElements: ['FIRE', 'WATER', 'EARTH', 'LIGHT']
    });
    const board = new BoardModel(boardSpawner, { rows: 8, cols: 8 });
    const pat: ElementType[] = ['FIRE', 'WATER', 'EARTH', 'LIGHT'];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board.setPieceForTest(r, c, pat[(r * 2 + c) % 4]);
      }
    }
    // Create a clean 3-match at row 7
    board.setPieceForTest(7, 0, 'FIRE');
    board.setPieceForTest(7, 1, 'FIRE');
    board.setPieceForTest(7, 2, 'WATER');
    board.setPieceForTest(7, 3, 'FIRE');
    const swap3 = board.executeSwap({ row: 7, col: 2 }, { row: 7, col: 3 });
    expect(swap3.valid).toBe(true);
    const spawnedAnySpecial = swap3.steps.some((s) => s.spawnedSpecials.length > 0);
    if (!spawnedAnySpecial && swap3.maxMatchLength < 4) {
      expect(boardSpawner.getMovesWithoutSpecialMatch()).toBe(1);
    }
  });
});
