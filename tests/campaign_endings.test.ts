import { describe, expect, it } from 'vitest';
import {
  ENDING_BY_ID,
  findCampaignNode,
  getAllCampaignNodes,
  getNextCampaignNode,
  GRIMOIRE_RULES,
  STORY_DIALOGUES,
  WORLDS
} from '../src/config/balance';
import { SpellLogSystem } from '../src/core/SpellLogSystem';
import { StorySystem } from '../src/core/StorySystem';
import { BoardModel } from '../src/systems/match3/BoardModel';
import { WeightedSpawner } from '../src/systems/match3/WeightedSpawner';
import type { ElementType, ObstacleType } from '../src/types/gameTypes';

function makeCleanBoard(seed = 2026): BoardModel {
  const spawner = new WeightedSpawner({
    seed,
    allowedElements: ['LIGHT', 'EARTH', 'WATER', 'FIRE']
  });
  const board = new BoardModel(spawner, { rows: 8, cols: 8 });
  // Fill checkerboard pattern with zero initial matches
  const pattern: ElementType[] = ['LIGHT', 'EARTH', 'WATER', 'FIRE'];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      board.setPieceForTest(r, c, pattern[(r * 2 + c) % 4]);
      board.setObstacleForTest(r, c, 'none');
    }
  }
  return board;
}

describe('Milestone 6 — Full 28-Station Campaign, Obstacles & 4 Endings', () => {
  it('verifies all 28 stations across 4 worlds, valid dialogues, and winnable clear_obstacle goals', () => {
    const nodes = getAllCampaignNodes();
    expect(nodes).toHaveLength(28);
    expect(WORLDS).toHaveLength(4);

    // Every world has 5 match3 + 1 minigame + 1 story_choice
    for (const world of WORLDS) {
      expect(world.levels).toHaveLength(7);
      expect(world.levels.filter((l) => l.type === 'match3')).toHaveLength(5);
      expect(world.levels.filter((l) => l.type === 'minigame')).toHaveLength(1);
      expect(world.levels.filter((l) => l.type === 'story_choice')).toHaveLength(1);
    }

    // Verify campaign chain walks cleanly from w1_l1 through w4_choice
    let cursor = findCampaignNode('w1_l1');
    let visited = 0;
    while (cursor) {
      visited += 1;
      cursor = getNextCampaignNode(cursor.level.id);
    }
    expect(visited).toBe(28);

    // Check every storyTriggerBefore / After and every clear_obstacle goal has enough cells
    for (const { level } of nodes) {
      if (level.storyTriggerBefore) {
        expect(STORY_DIALOGUES[level.storyTriggerBefore]).toBeDefined();
      }
      if (level.storyTriggerAfter) {
        expect(STORY_DIALOGUES[level.storyTriggerAfter]).toBeDefined();
      }

      if (level.type === 'match3' && level.goals) {
        const countsByType: Partial<Record<ObstacleType, number>> = {};
        for (const ob of level.obstacles ?? []) {
          if ('cells' in ob && Array.isArray(ob.cells)) {
            countsByType[ob.type] = (countsByType[ob.type] ?? 0) + ob.cells.length;
          } else if ('row' in ob && 'col' in ob) {
            countsByType[ob.type] = (countsByType[ob.type] ?? 0) + 1;
          }
        }

        for (const goal of level.goals) {
          if (goal.kind === 'clear_obstacle' && goal.obstacle) {
            const available = countsByType[goal.obstacle] ?? 0;
            expect(available).toBeGreaterThanOrEqual(goal.target);
          }
        }
      }
    }
  });

  it('tracks clear_obstacle accurately for ice_1 (1 hit), ice_2 (2 hits), lock (unlocks in place), and sand (adjacent/in-cell)', () => {
    // 1. ice_1: cleared in 1 match hit
    {
      const board = makeCleanBoard(101);
      board.setPieceForTest(4, 2, 'LIGHT');
      board.setPieceForTest(4, 3, 'LIGHT');
      board.setPieceForTest(4, 4, 'EARTH');
      board.setPieceForTest(4, 5, 'LIGHT');
      board.setObstacleForTest(4, 2, 'ice_1');

      const res = board.executeSwap({ row: 4, col: 4 }, { row: 4, col: 5 });
      expect(res.valid).toBe(true);
      expect(res.steps[0].clearedObstaclesByType.ice_1).toBe(1);
      expect(board.getCell(4, 2)?.obstacle).toBe('none');
    }

    // 2. ice_2: 1st hit degrades ice_2 -> ice_1 (not yet counted); 2nd hit clears ice_1 -> none and credits ice_2!
    {
      const board = makeCleanBoard(202);
      board.setPieceForTest(6, 2, 'LIGHT');
      board.setPieceForTest(6, 3, 'LIGHT');
      board.setPieceForTest(6, 4, 'EARTH');
      board.setPieceForTest(6, 5, 'LIGHT');
      board.setObstacleForTest(6, 2, 'ice_2');

      const hit1 = board.executeSwap({ row: 6, col: 4 }, { row: 6, col: 5 });
      expect(hit1.valid).toBe(true);
      expect(hit1.steps[0].clearedObstaclesByType.ice_2 ?? 0).toBe(0);
      expect(board.getCell(6, 2)?.obstacle).toBe('ice_1');
      expect(board.getCell(6, 2)?.initialObstacle).toBe('ice_2');

      // Re-arrange row 6 without resetting obstacle state at (6, 2)
      board.setPieceForTest(6, 2, 'FIRE');
      board.setPieceForTest(6, 3, 'FIRE');
      board.setPieceForTest(6, 4, 'WATER');
      board.setPieceForTest(6, 5, 'FIRE');

      const hit2 = board.executeSwap({ row: 6, col: 4 }, { row: 6, col: 5 });
      expect(hit2.valid).toBe(true);
      expect(hit2.steps[0].clearedObstaclesByType.ice_2).toBe(1);
      expect(board.getCell(6, 2)?.obstacle).toBe('none');
    }

    // 3. lock: enters match, unlocks in place without deleting piece in step 0, and credits lock
    {
      const board = makeCleanBoard(303);
      board.setPieceForTest(5, 2, 'WATER');
      board.setPieceForTest(5, 3, 'WATER');
      board.setPieceForTest(5, 4, 'EARTH');
      board.setPieceForTest(5, 5, 'WATER');
      board.setObstacleForTest(5, 2, 'lock');

      const lockedPieceId = board.getCell(5, 2)!.piece!.id;
      const res = board.executeSwap({ row: 5, col: 4 }, { row: 5, col: 5 });
      expect(res.valid).toBe(true);
      expect(res.steps[0].clearedObstaclesByType.lock).toBe(1);
      // Locked piece was NOT removed in clearedCells of step 0
      expect(res.steps[0].clearedCells.some((c) => c.pieceId === lockedPieceId)).toBe(false);
      expect(board.getCell(5, 2)?.obstacle).toBe('none');
    }

    // 4. sand: cleared by orthogonal adjacent match (row 5 match clears sand at row 6!)
    {
      const board = makeCleanBoard(404);
      board.setPieceForTest(5, 2, 'EARTH');
      board.setPieceForTest(5, 3, 'EARTH');
      board.setPieceForTest(5, 4, 'LIGHT');
      board.setPieceForTest(5, 5, 'EARTH');
      board.setObstacleForTest(6, 3, 'sand');

      const res = board.executeSwap({ row: 5, col: 4 }, { row: 5, col: 5 });
      expect(res.valid).toBe(true);
      expect(res.steps[0].clearedObstaclesByType.sand).toBe(1);
      expect(board.getCell(6, 3)?.obstacle).toBe('none');
    }
  });

  it('prevents knowledgeReward farming across all 28 stations and handles w1..w4 choices idempotently', () => {
    const story = new StorySystem();
    const rewardedIds: string[] = [];

    // Award every station's mandatory knowledge twice — total must stay strictly 44
    for (const { level } of getAllCampaignNodes()) {
      const reward = level.knowledgeReward ?? 0;
      story.awardLevelKnowledgeOnce(level.id, reward, rewardedIds);
      const dup = story.awardLevelKnowledgeOnce(level.id, reward, rewardedIds);
      expect(dup).toBe(0);
    }
    expect(story.getState().knowledge).toBe(44);

    // Apply all 4 world choices and verify idempotency + clean lab switching
    const choicesMade: Record<string, string> = {};
    for (const chId of ['w1_choice', 'w2_choice', 'w3_choice', 'w4_choice']) {
      const node = findCampaignNode(chId)!;
      const opts = node.level.choices!;
      const firstApply = story.applyChoiceOption(opts[0], chId, choicesMade, opts);
      expect(firstApply.applied).toBe(true);

      const snapshotAfterFirst = { ...story.getState() };
      const dupApply = story.applyChoiceOption(opts[0], chId, choicesMade, opts);
      expect(dupApply.applied).toBe(false);
      expect(story.getState()).toEqual(snapshotAfterFirst);

      // Switching to option[1] reverses option[0] and applies option[1]
      const switchApply = story.applyChoiceOption(opts[1], chId, choicesMade, opts);
      expect(switchApply.applied).toBe(true);
      expect(switchApply.changedFromPrevious).toBe(true);
      expect(choicesMade[chId]).toBe(opts[1].id);
    }
  });

  it('simulates all 4 endings end-to-end using real numbers from levels.json', () => {
    const allNodes = getAllCampaignNodes();

    const awardAllMandatoryKnowledge = (story: StorySystem): void => {
      const rewarded: string[] = [];
      for (const { level } of allNodes) {
        if (level.knowledgeReward) {
          story.awardLevelKnowledgeOnce(level.id, level.knowledgeReward, rewarded);
        }
      }
    };

    const pickChoice = (story: StorySystem, choiceLevelId: string, optionId: string, map: Record<string, string>) => {
      const node = findCampaignNode(choiceLevelId)!;
      const opts = node.level.choices!;
      const opt = opts.find((o) => o.id === optionId)!;
      story.applyChoiceOption(opt, choiceLevelId, map, opts);
    };

    // PATH 1: Extreme Crimson / Collapses -> Mother's Echo once -> Permanent Death -> ending_death_silent
    {
      const story = new StorySystem();
      let echoTriggers = 0;
      for (let i = 0; i < 12; i++) {
        const res = story.recordCollapseOrLoss();
        if (res.motherEcho.triggered) echoTriggers += 1;
      }
      expect(echoTriggers).toBe(1);
      expect(story.isPermanentDeath()).toBe(true);
      expect(story.evaluateEnding()).toBe('ending_death_silent');
      expect(ENDING_BY_ID.ending_death_silent.audioOverride).toBe('wind_empty');
    }

    // PATH 2: Weak / Avoidant Path (mandatory 44 + weak choices = 46 < 58, no insight bonus) -> ending_rosy_delusion
    {
      const story = new StorySystem();
      const chosen: Record<string, string> = {};
      awardAllMandatoryKnowledge(story);
      pickChoice(story, 'w1_choice', 'w1_hide_eyes', chosen); // +0 knowledge, sanity +5
      pickChoice(story, 'w2_choice', 'w2_close_ledger', chosen); // +0 knowledge, leave +1
      pickChoice(story, 'w3_choice', 'accept_as_is', chosen); // +2 knowledge
      pickChoice(story, 'w4_choice', 'choice_free_departure', chosen); // +0 knowledge, leave +2

      expect(story.getState().knowledge).toBe(46);
      expect(story.evaluateEnding(undefined, { atEndingGate: true, chapterChoicesMade: chosen })).toBe(
        'ending_rosy_delusion'
      );
      expect(ENDING_BY_ID.ending_rosy_delusion.paletteOverride?.bg).toBe('#FF9CE3');
    }

    // PATH 3: Aware Justice Path (mandatory 44 + truth/mercy choices 32 + Grimoire 13 rules 15 = 91) -> ending_sovereign_redress
    {
      const story = new StorySystem();
      const spellLog = new SpellLogSystem({}, false);
      const chosen: Record<string, string> = {};
      awardAllMandatoryKnowledge(story);

      // Discover 13 unique rules in Grimoire -> triggers +15 knowledge, +5 sanity once
      for (let i = 0; i < 13; i++) {
        const rule = GRIMOIRE_RULES[i];
        const r = spellLog.recordAttempt(rule.ruleId, rule.formula.join('+'), 'amplify', Date.now());
        if (r.insightBonus.triggered) {
          story.applyNarrativeDelta({
            knowledge: r.insightBonus.knowledge,
            sanity: r.insightBonus.sanity
          });
        }
      }

      pickChoice(story, 'w1_choice', 'w1_demand_truth', chosen); // knowledge +6 (0 mercy/leave)
      pickChoice(story, 'w2_choice', 'w2_memorize_names', chosen); // mercy +1, knowledge +8, sanity -4
      pickChoice(story, 'w3_choice', 'prepare_alternative_first', chosen); // mercy +1, knowledge +6
      pickChoice(story, 'w4_choice', 'choice_throne_justice', chosen); // mercy +2, knowledge +12

      expect(story.getState().knowledge).toBe(91);
      expect(story.getState().mercyChoices).toBe(4);
      expect(story.getState().leaveChoices).toBe(0);
      expect(story.evaluateEnding(undefined, { atEndingGate: true, chapterChoicesMade: chosen })).toBe(
        'ending_sovereign_redress'
      );
    }

    // PATH 4: Aware Survivor / Leave Fallback (mandatory 44 + 13-rule Grimoire 15 + reject_immediately + leave -> k=62 >= 58) -> ending_free_departure
    {
      const story = new StorySystem();
      const spellLog = new SpellLogSystem({}, false);
      const chosen: Record<string, string> = {};
      awardAllMandatoryKnowledge(story);

      for (let i = 0; i < 13; i++) {
        const rule = GRIMOIRE_RULES[i];
        const r = spellLog.recordAttempt(rule.ruleId, rule.formula.join('+'), 'amplify', Date.now());
        if (r.insightBonus.triggered) {
          story.applyNarrativeDelta({
            knowledge: r.insightBonus.knowledge,
            sanity: r.insightBonus.sanity
          });
        }
      }

      pickChoice(story, 'w1_choice', 'w1_hide_eyes', chosen); // sanity +5 (0 mercy/leave)
      pickChoice(story, 'w2_choice', 'w2_close_ledger', chosen); // leave +1
      pickChoice(story, 'w3_choice', 'reject_immediately', chosen); // knowledge +3
      pickChoice(story, 'w4_choice', 'choice_free_departure', chosen); // leave +2, sanity +10

      expect(story.getState().knowledge).toBe(62);
      expect(story.getState().leaveChoices).toBe(3);
      expect(story.evaluateEnding(undefined, { atEndingGate: true, chapterChoicesMade: chosen })).toBe(
        'ending_free_departure'
      );
    }
  });
});
