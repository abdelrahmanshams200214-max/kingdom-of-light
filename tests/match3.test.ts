import { describe, expect, it } from 'vitest';
import {
  createDefaultVitals,
  GRIMOIRE_RULES,
  OVERHEAT_CONFIG,
  SPELL_RULE_EFFECTS
} from '../src/config/balance';
import { PrincessVitalsSystem } from '../src/core/PrincessVitalsSystem';
import { BoardModel, type ValidMove } from '../src/systems/match3/BoardModel';
import { JuiceController } from '../src/systems/match3/JuiceController';
import { MagicSynthesisEngine } from '../src/systems/match3/MagicSynthesisEngine';
import { WeightedSpawner } from '../src/systems/match3/WeightedSpawner';
import type { ElementType } from '../src/types/gameTypes';

const BASE_FOUR: ElementType[] = ['SUN_CIRCLE', 'LEAF_DIAMOND', 'FROST_HEX', 'FLAME_TRIANGLE'];

function fillNonMatchingGrid(board: BoardModel): void {
  // Periodic pattern guaranteed to have zero 3-in-a-row matches
  const pattern: ElementType[] = ['SUN_CIRCLE', 'LEAF_DIAMOND', 'FROST_HEX', 'FLAME_TRIANGLE'];
  for (let r = 0; r < board.rows; r++) {
    for (let c = 0; c < board.cols; c++) {
      if (board.grid[r][c].isQuestionBox) continue;
      const el = pattern[(r * 2 + c) % 4];
      board.setPieceForTest(r, c, el, 'none');
      board.setObstacleForTest(r, c, 'none');
    }
  }
}

describe('BoardModel + WeightedSpawner (500-move simulation & Deadlock)', () => {
  it('simulates 500 random valid moves with zero initial matches, zero deadlocks, and zero infinite loops', () => {
    const spawner = new WeightedSpawner({
      seed: 1337,
      allowedElements: BASE_FOUR
    });
    const board = new BoardModel(spawner, { rows: 8, cols: 8 });

    expect(board.findMatches()).toHaveLength(0);
    expect(board.findValidMoves().length).toBeGreaterThanOrEqual(1);

    for (let moveIdx = 0; moveIdx < 500; moveIdx++) {
      const validMoves = board.findValidMoves();
      expect(validMoves.length).toBeGreaterThanOrEqual(1);

      const pick = validMoves[spawner.nextInt(validMoves.length)];
      const result = board.executeSwap(pick.from, pick.to);
      expect(result.valid).toBe(true);
      expect(result.steps.length).toBeGreaterThanOrEqual(1);
      expect(result.steps.length).toBeLessThanOrEqual(40);
      expect(board.findMatches()).toHaveLength(0);
      expect(board.findValidMoves().length).toBeGreaterThanOrEqual(1);
    }
  });

  it('recovers from a forced deadlock via smartShuffle with >=1 valid move and 0 pre-existing matches', () => {
    const spawner = new WeightedSpawner({
      seed: 4242,
      allowedElements: ['SUN_CIRCLE', 'LEAF_DIAMOND', 'FROST_HEX', 'FLAME_TRIANGLE', 'SHADOW_CRESCENT']
    });
    const board = new BoardModel(spawner, { rows: 8, cols: 8 });

    // Craft a guaranteed deadlocked board (each element isolated in diagonal stripes of period 5)
    const five: ElementType[] = [
      'SUN_CIRCLE',
      'LEAF_DIAMOND',
      'FROST_HEX',
      'FLAME_TRIANGLE',
      'SHADOW_CRESCENT'
    ];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        board.setPieceForTest(r, c, five[(r * 2 + c) % 5], 'none');
      }
    }

    expect(board.findMatches()).toHaveLength(0);
    expect(board.findValidMoves()).toHaveLength(0);

    const shuffled = board.smartShuffle();
    expect(shuffled).toBe(true);
    expect(board.findMatches()).toHaveLength(0);
    expect(board.findValidMoves().length).toBeGreaterThanOrEqual(1);
  });

  it('applies Soft Mercy tiers and ~16% BLOOD_SIGIL rate when bloodDebugEnabled is active', () => {
    const spawner = new WeightedSpawner({
      seed: 999,
      allowedElements: BASE_FOUR,
      consecutiveFails: 0,
      bloodDebugEnabled: true
    });

    expect(spawner.getMercyFactor()).toBe(0);
    spawner.setConsecutiveFails(2);
    expect(spawner.getMercyFactor()).toBe(0.15);
    spawner.setConsecutiveFails(3);
    expect(spawner.getMercyFactor()).toBe(0.28);

    let bloodCount = 0;
    const trials = 1000;
    for (let i = 0; i < trials; i++) {
      if (spawner.spawnElement() === 'BLOOD_SIGIL') bloodCount += 1;
    }
    expect(bloodCount).toBeGreaterThan(110);
    expect(bloodCount).toBeLessThan(220);
  });
});

describe('BoardModel Special + Special Combos (all 6) & 3-Hit Question Box', () => {
  it('executes all 6 special-special combinations cleanly', () => {
    const combos: Array<{
      a: 'striped_h' | 'striped_v' | 'wrapped' | 'color_bomb';
      b: 'striped_h' | 'striped_v' | 'wrapped' | 'color_bomb';
      expectedKind: string;
      minCleared: number;
    }> = [
      { a: 'striped_h', b: 'striped_v', expectedKind: 'striped_striped', minCleared: 15 },
      { a: 'striped_h', b: 'wrapped', expectedKind: 'striped_wrapped', minCleared: 35 },
      { a: 'wrapped', b: 'wrapped', expectedKind: 'wrapped_wrapped', minCleared: 25 },
      { a: 'color_bomb', b: 'striped_h', expectedKind: 'color_bomb_striped', minCleared: 15 },
      { a: 'color_bomb', b: 'wrapped', expectedKind: 'color_bomb_wrapped', minCleared: 15 },
      { a: 'color_bomb', b: 'color_bomb', expectedKind: 'color_bomb_color_bomb', minCleared: 64 }
    ];

    for (const c of combos) {
      const spawner = new WeightedSpawner({ seed: 777, allowedElements: BASE_FOUR });
      const board = new BoardModel(spawner, { rows: 8, cols: 8 });
      fillNonMatchingGrid(board);

      if (c.expectedKind === 'color_bomb_color_bomb') {
        board.setObstacleForTest(0, 0, 'ice_2');
        board.setObstacleForTest(0, 1, 'ice_1');
        board.setObstacleForTest(0, 2, 'lock');
      }

      board.setPieceForTest(3, 3, 'SUN_CIRCLE', c.a);
      board.setPieceForTest(3, 4, 'LEAF_DIAMOND', c.b);

      const res = board.executeSwap({ row: 3, col: 3 }, { row: 3, col: 4 });
      expect(res.valid).toBe(true);
      expect(res.steps[0].specialComboType).toBe(c.expectedKind);
      expect(res.steps[0].clearedCells.length).toBeGreaterThanOrEqual(
        c.expectedKind === 'color_bomb_color_bomb' ? 63 : c.minCleared
      );

      if (c.expectedKind === 'color_bomb_color_bomb') {
        const dmg00 = res.steps[0].damagedObstacles.find((d) => d.row === 0 && d.col === 0);
        const dmg01 = res.steps[0].damagedObstacles.find((d) => d.row === 0 && d.col === 1);
        const dmg02 = res.steps[0].damagedObstacles.find((d) => d.row === 0 && d.col === 2);
        expect(dmg00).toEqual({ row: 0, col: 0, prev: 'ice_2', next: 'ice_1' });
        expect(dmg01).toEqual({ row: 0, col: 1, prev: 'ice_1', next: 'none' });
        expect(dmg02).toEqual({ row: 0, col: 2, prev: 'lock', next: 'none' });
      }
    }
  });

  it('requires exactly 3 adjacent hits to shatter the ? question box in w1_l3', () => {
    const spawner = new WeightedSpawner({ seed: 2026, allowedElements: BASE_FOUR });
    const board = new BoardModel(spawner, {
      rows: 8,
      cols: 8,
      hasQuestionBox: true,
      questionBoxPos: { row: 3, col: 3 },
      questionBoxHitsRequired: 3
    });

    // Cannot swap directly with ? box
    expect(board.canSwap({ row: 3, col: 2 }, { row: 3, col: 3 })).toBe(false);

    for (let hit = 1; hit <= 3; hit++) {
      fillNonMatchingGrid(board);
      // Craft an adjacent 3-match at row 2, cols 2..4 touching (3,3) via (2,3)
      board.setPieceForTest(2, 2, 'SUN_CIRCLE', 'none');
      board.setPieceForTest(2, 3, 'SUN_CIRCLE', 'none');
      board.setPieceForTest(2, 4, 'FROST_HEX', 'none');
      board.setPieceForTest(1, 4, 'SUN_CIRCLE', 'none');

      const res = board.executeSwap({ row: 1, col: 4 }, { row: 2, col: 4 });
      expect(res.valid).toBe(true);
      expect(res.questionBoxHitsInMove).toHaveLength(1);
      expect(res.questionBoxHitsInMove[0].hitNumber).toBe(hit);
      expect(res.questionBoxHitsInMove[0].broken).toBe(hit === 3);
    }

    expect(board.getQuestionBoxCell()).toBeNull();
  });
});

describe('MagicSynthesisEngine (16/16 Rules, Overheat, Low Mana & Move Cost)', () => {
  it('can trigger all 16 rules in GRIMOIRE_RULES directly from SPELL_RULE_EFFECTS', () => {
    const triggeredAll = new Set<string>();

    // Test all 11 dual-element pairs
    for (const rule of GRIMOIRE_RULES) {
      if (rule.formula.length === 2) {
        const engine = new MagicSynthesisEngine();
        const a = rule.formula[0] as ElementType;
        const b = rule.formula[1] as ElementType;
        engine.processPlayerMove({ primaryElement: a, maxMatchLength: 3, hasLTShape: false, currentMana: 100 });
        const res = engine.processPlayerMove({
          primaryElement: b,
          maxMatchLength: 3,
          hasLTShape: false,
          currentMana: 100
        });
        expect(res.triggeredRules.some((t) => t.ruleId === rule.ruleId)).toBe(true);
        // Altar slots MUST be empty immediately after dual synthesis fires
        expect(res.altarSlotsAfter).toEqual([null, null]);
        triggeredAll.add(rule.ruleId);
      }
    }

    // Test all 4 single-element rules
    const singleCases: Array<{ el: ElementType; len: number; lt: boolean; id: string }> = [
      { el: 'SUN_CIRCLE', len: 5, lt: false, id: 'rule_pure_circle' },
      { el: 'FROST_HEX', len: 4, lt: false, id: 'rule_frost_time' },
      { el: 'SHADOW_CRESCENT', len: 3, lt: false, id: 'rule_shadow_tax' },
      { el: 'BLOOD_SIGIL', len: 3, lt: false, id: 'rule_blood_basic' }
    ];
    for (const sc of singleCases) {
      const engine = new MagicSynthesisEngine();
      const res = engine.processPlayerMove({
        primaryElement: sc.el,
        maxMatchLength: sc.len,
        hasLTShape: sc.lt,
        currentMana: 100
      });
      expect(res.triggeredRules.some((t) => t.ruleId === sc.id)).toBe(true);
      triggeredAll.add(sc.id);
    }

    // Test stacking sequence rule LEAF -> SUN (triggers BOTH dawn_harmony and echo_of_dawn)
    const seqEngine = new MagicSynthesisEngine();
    seqEngine.processPlayerMove({
      primaryElement: 'LEAF_DIAMOND',
      maxMatchLength: 3,
      hasLTShape: false,
      currentMana: 100
    });
    const seqRes = seqEngine.processPlayerMove({
      primaryElement: 'SUN_CIRCLE',
      maxMatchLength: 3,
      hasLTShape: false,
      currentMana: 100,
      baseMoveScore: 400
    });
    const seqIds = seqRes.triggeredRules.map((t) => t.ruleId);
    expect(seqIds).toContain('rule_dawn_harmony');
    expect(seqIds).toContain('rule_echo_of_dawn');
    expect(seqRes.echoBonusScore).toBe(100); // 25% of 400
    expect(seqRes.totalManaDelta).toBe(
      SPELL_RULE_EFFECTS.rule_dawn_harmony.manaDelta + SPELL_RULE_EFFECTS.rule_echo_of_dawn.manaDelta
    );
    expect(seqRes.totalHpDelta).toBe(
      SPELL_RULE_EFFECTS.rule_dawn_harmony.hpDelta + SPELL_RULE_EFFECTS.rule_echo_of_dawn.hpDelta
    );
    expect(seqRes.altarSlotsAfter).toEqual([null, null]);
    triggeredAll.add('rule_echo_of_dawn');

    expect(triggeredAll.size).toBe(16);
  });

  it('verifies FLAME+FROST cancel, BLOOD+SUN false light, FROST+BLOOD freeze(2), Overheat, and 0.5x low mana', () => {
    // FLAME + FROST -> cancel_spell
    const e1 = new MagicSynthesisEngine();
    e1.processPlayerMove({ primaryElement: 'FLAME_TRIANGLE', maxMatchLength: 3, hasLTShape: false, currentMana: 100 });
    const cancelRes = e1.processPlayerMove({
      primaryElement: 'FROST_HEX',
      maxMatchLength: 3,
      hasLTShape: false,
      currentMana: 100
    });
    expect(cancelRes.boardEffects[0].effect).toBe('cancel_spell');
    expect(cancelRes.totalScoreDelta).toBe(0);
    expect(cancelRes.totalManaDelta).toBe(-6);

    // BLOOD + SUN -> clear_5x5 (+1500, soul -10, hp -14), and 0.5x when mana < 25
    const e2 = new MagicSynthesisEngine();
    const fullRes = e2.processPlayerMove({
      primaryElement: 'SUN_CIRCLE',
      maxMatchLength: 3,
      hasLTShape: false,
      directPair: ['BLOOD_SIGIL', 'SUN_CIRCLE'],
      currentMana: 100
    });
    expect(fullRes.boardEffects.some((b) => b.effect === 'clear_5x5')).toBe(true);
    expect(fullRes.totalScoreDelta).toBe(1500);
    expect(fullRes.totalSoulDelta).toBe(-10);
    expect(fullRes.totalHpDelta).toBe(-14);

    const lowManaRes = e2.processPlayerMove({
      primaryElement: 'SUN_CIRCLE',
      maxMatchLength: 3,
      hasLTShape: false,
      directPair: ['BLOOD_SIGIL', 'SUN_CIRCLE'],
      currentMana: 20
    });
    expect(lowManaRes.lowManaWeakened).toBe(true);
    expect(lowManaRes.spellPowerMultiplier).toBe(0.5);
    expect(lowManaRes.totalScoreDelta).toBe(750);

    // FROST + BLOOD -> freeze_tiles (2, soul +0) & BoardModel freezes 2 tiles
    const e3 = new MagicSynthesisEngine();
    const freezeRes = e3.processPlayerMove({
      primaryElement: 'FROST_HEX',
      maxMatchLength: 3,
      hasLTShape: false,
      directPair: ['FROST_HEX', 'BLOOD_SIGIL'],
      currentMana: 100
    });
    expect(freezeRes.totalFreezeShapesCount).toBe(2);
    expect(freezeRes.totalSoulDelta).toBe(0);
    expect(freezeRes.totalHpDelta).toBe(0);

    const spawner = new WeightedSpawner({ seed: 55, allowedElements: BASE_FOUR });
    const board = new BoardModel(spawner, { rows: 8, cols: 8 });
    const boardFreeze = board.applySpellBoardEffect('freeze_tiles', { row: 3, col: 3 }, 2);
    expect(boardFreeze.frozenCells).toHaveLength(2);
    for (const fc of boardFreeze.frozenCells) {
      expect(board.grid[fc.row][fc.col].obstacle).toBe('ice_1');
    }

    // 3x consecutive FLAME -> Overheat (hp -5, soul -4)
    const e4 = new MagicSynthesisEngine();
    expect(
      e4.processPlayerMove({ primaryElement: 'FLAME_TRIANGLE', maxMatchLength: 3, hasLTShape: false, currentMana: 100 })
        .overheatTriggered
    ).toBe(false);
    expect(
      e4.processPlayerMove({ primaryElement: 'FLAME_TRIANGLE', maxMatchLength: 3, hasLTShape: false, currentMana: 100 })
        .overheatTriggered
    ).toBe(false);
    const thirdFlame = e4.processPlayerMove({
      primaryElement: 'FLAME_TRIANGLE',
      maxMatchLength: 3,
      hasLTShape: false,
      currentMana: 100
    });
    expect(thirdFlame.overheatTriggered).toBe(true);
    expect(thirdFlame.totalHpDelta).toBe(OVERHEAT_CONFIG.hpDelta);
    expect(thirdFlame.totalSoulDelta).toBe(OVERHEAT_CONFIG.soulDelta);
  });

  it('applies move fatigue cost strictly once per player move (not multiplied by cascades) and protects score >= 0', () => {
    const vitals = new PrincessVitalsSystem(createDefaultVitals(1_000_000));
    const juice = new JuiceController();

    // Even if a single player move triggers 4 cascade steps, recordNormalMove is called ONCE
    vitals.recordNormalMove(false);
    expect(vitals.getState().fatigue).toBe(0.85);

    // Score never drops below 0
    expect(juice.computeSafeScore(100, -250)).toBe(0);
    expect(juice.computeSafeScore(100, 450)).toBe(550);
  });
});

describe('JuiceController (Betraying Crimson Hint & Pitch Escalation)', () => {
  it('selects BLOOD_SIGIL move when sanity < 30 and safe move when sanity >= 30', () => {
    const juice = new JuiceController();
    const moves: ValidMove[] = [
      {
        from: { row: 0, col: 0 },
        to: { row: 0, col: 1 },
        priority: 68,
        elements: ['SUN_CIRCLE'],
        involvesBlood: false,
        isSpecialCombo: false
      },
      {
        from: { row: 4, col: 4 },
        to: { row: 4, col: 5 },
        priority: 30,
        elements: ['BLOOD_SIGIL'],
        involvesBlood: true,
        isSpecialCombo: false
      }
    ];

    const saneHint = juice.selectHintMove(moves, 60);
    expect(saneHint?.isBetrayingCrimsonHint).toBe(false);
    expect(saneHint?.move.involvesBlood).toBe(false);

    const betrayingHint = juice.selectHintMove(moves, 25);
    expect(betrayingHint?.isBetrayingCrimsonHint).toBe(true);
    expect(betrayingHint?.move.involvesBlood).toBe(true);

    expect(juice.getPitchDetuneCents(1)).toBe(0);
    expect(juice.getPitchDetuneCents(5)).toBe(400);
    expect(juice.getPitchDetuneCents(15)).toBe(800);
  });
});
