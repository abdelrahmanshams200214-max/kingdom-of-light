#!/usr/bin/env node
/**
 * Offline Monte Carlo & Spell Balance Simulator for Kingdom of Light v2.0
 * Runs strictly in Node.js (zero external deps, zero runtime footprint in dist/).
 *
 * Usage:
 *   node scripts/spell_balance_sim.mjs
 *   node scripts/spell_balance_sim.mjs --boards=5000
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function createMulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseBoardsArg() {
  const arg = process.argv.find((a) => a.startsWith('--boards='));
  if (!arg) return 5000;
  const parsed = Number(arg.split('=')[1]);
  return Number.isFinite(parsed) && parsed >= 100 ? Math.floor(parsed) : 5000;
}

function buildObstacleMask(level, rows, cols) {
  const locked = Array.from({ length: rows }, () => new Uint8Array(cols));
  const blocked = Array.from({ length: rows }, () => new Uint8Array(cols));

  if (level.hasQuestionBox && level.questionBoxPos) {
    const { row, col } = level.questionBoxPos;
    if (row >= 0 && row < rows && col >= 0 && col < cols) {
      blocked[row][col] = 1;
    }
  }

  for (const entry of level.obstacles ?? []) {
    if (entry.type !== 'lock') continue;
    if (Array.isArray(entry.cells)) {
      for (const [r, c] of entry.cells) {
        if (r >= 0 && r < rows && c >= 0 && c < cols) {
          locked[r][c] = 1;
        }
      }
    } else if (typeof entry.row === 'number' && typeof entry.col === 'number') {
      locked[entry.row][entry.col] = 1;
    }
  }
  return { locked, blocked };
}

function maxRunAt(grid, blocked, rows, cols, r, c) {
  const el = grid[r][c];
  if (el < 0) return { len: 0, isLT: false };

  let hLen = 1;
  for (let cc = c - 1; cc >= 0 && !blocked[r][cc] && grid[r][cc] === el; cc--) hLen++;
  for (let cc = c + 1; cc < cols && !blocked[r][cc] && grid[r][cc] === el; cc++) hLen++;

  let vLen = 1;
  for (let rr = r - 1; rr >= 0 && !blocked[rr][c] && grid[rr][c] === el; rr--) vLen++;
  for (let rr = r + 1; rr < rows && !blocked[rr][c] && grid[rr][c] === el; rr++) vLen++;

  return {
    len: Math.max(hLen, vLen),
    isLT: hLen >= 3 && vLen >= 3
  };
}

function simulateStage(scheduleEntry, level, boardsPerStage, baseSeed) {
  const rows = level.rows ?? 8;
  const cols = level.cols ?? 8;
  const elemCount = scheduleEntry.allowedElements.length;
  const goalBonus = scheduleEntry.goalElementWeightBonus ?? 0;
  const { locked, blocked } = buildObstacleMask(level, rows, cols);
  const prng = createMulberry32(baseSeed);

  // Build element weight table (index 0 receives goalElementWeightBonus if level has a collect_element goal)
  const hasCollectGoal = (level.goals ?? []).some((g) => g.kind === 'collect_element');
  const weights = new Float64Array(elemCount);
  let totalW = 0;
  for (let i = 0; i < elemCount; i++) {
    weights[i] = i === 0 && hasCollectGoal ? 1 + goalBonus : 1;
    totalW += weights[i];
  }

  const grid = Array.from({ length: rows }, () => new Int8Array(cols));
  let sumMoves = 0;
  let deadlocks = 0;
  let boardsWithSpecial45 = 0;

  for (let b = 0; b < boardsPerStage; b++) {
    // Generate valid 8x8 initial board with zero pre-existing 3-in-a-row matches
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (blocked[r][c]) {
          grid[r][c] = -1;
          continue;
        }
        const forbidH =
          c >= 2 && !blocked[r][c - 1] && !blocked[r][c - 2] && grid[r][c - 1] === grid[r][c - 2]
            ? grid[r][c - 1]
            : -1;
        const forbidV =
          r >= 2 && !blocked[r - 1][c] && !blocked[r - 2][c] && grid[r - 1][c] === grid[r - 2][c]
            ? grid[r - 1][c]
            : -1;

        let availW = 0;
        for (let i = 0; i < elemCount; i++) {
          if (i !== forbidH && i !== forbidV) availW += weights[i];
        }
        let roll = prng() * availW;
        let picked = elemCount - 1;
        for (let i = 0; i < elemCount; i++) {
          if (i === forbidH || i === forbidV) continue;
          roll -= weights[i];
          if (roll <= 0) {
            picked = i;
            break;
          }
        }
        grid[r][c] = picked;
      }
    }

    // Count all valid adjacent swaps and 4+/5-match / L-T opportunities
    let validMoves = 0;
    let hasSpecial45 = false;

    const testSwap = (r1, c1, r2, c2) => {
      if (blocked[r1][c1] || blocked[r2][c2] || locked[r1][c1] || locked[r2][c2]) return;
      const a = grid[r1][c1];
      const d = grid[r2][c2];
      if (a === d) return;

      grid[r1][c1] = d;
      grid[r2][c2] = a;

      const m1 = maxRunAt(grid, blocked, rows, cols, r1, c1);
      const m2 = maxRunAt(grid, blocked, rows, cols, r2, c2);

      grid[r1][c1] = a;
      grid[r2][c2] = d;

      const bestLen = Math.max(m1.len, m2.len);
      if (bestLen >= 3) {
        validMoves++;
        if (bestLen >= 4 || m1.isLT || m2.isLT) {
          hasSpecial45 = true;
        }
      }
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols) testSwap(r, c, r, c + 1);
        if (r + 1 < rows) testSwap(r, c, r + 1, c);
      }
    }

    sumMoves += validMoves;
    if (validMoves === 0) deadlocks++;
    if (hasSpecial45) boardsWithSpecial45++;
  }

  return {
    levelId: scheduleEntry.levelId,
    elements: elemCount,
    movesLimit: scheduleEntry.movesLimit,
    locks: (level.obstacles ?? []).reduce(
      (acc, o) => acc + (o.type === 'lock' ? (o.cells ? o.cells.length : 1) : 0),
      0
    ),
    avgMoves: sumMoves / boardsPerStage,
    deadlockRatePct: (deadlocks / boardsPerStage) * 100,
    special45RatePct: (boardsWithSpecial45 / boardsPerStage) * 100
  };
}

function auditV2CoreAndLevels(v2, levels) {
  const failures = [];
  const pass = (msg) => console.log(`  [PASS] ${msg}`);
  const fail = (msg) => {
    console.error(`  [FAIL] ${msg}`);
    failures.push(msg);
  };

  console.log('\n=== V2 Balance, Neutrality, Loop-Cap & Parity Audit ===');

  // 1. fatiguePerMove & mandatory knowledgeReward & w1_l3 question box
  if (levels.vitalDefaults.fatiguePerMove === 0.62 && v2.meta.fatiguePerMove === 0.62) {
    pass('fatiguePerMove = 0.62 aligned across levels.json and v2_core.json');
  } else {
    fail(
      `fatiguePerMove mismatch: levels=${levels.vitalDefaults.fatiguePerMove}, v2=${v2.meta.fatiguePerMove}`
    );
  }

  const levelById = new Map();
  let totalMandatoryK = 0;
  for (const w of levels.worlds) {
    for (const l of w.levels) {
      levelById.set(l.id, l);
      totalMandatoryK += l.knowledgeReward ?? 0;
    }
  }
  if (totalMandatoryK === 44) {
    pass('Total mandatory knowledgeReward across 28 stations = 44');
  } else {
    fail(`Total mandatory knowledgeReward drifted: ${totalMandatoryK} !== 44`);
  }

  const w1l3 = levelById.get('w1_l3');
  const qGoal = w1l3?.goals?.find((g) => g.kind === 'break_question_box');
  if (qGoal && qGoal.target === 3) {
    pass('w1_l3 break_question_box target strictly preserved at 3');
  } else {
    fail('w1_l3 break_question_box target altered!');
  }

  // 2. movesLimit & obstacle-count parity across all 20 Match-3 stages
  let movesMismatches = 0;
  let obstacleViolations = 0;
  for (const sched of v2.worldElementSchedule) {
    const lvl = levelById.get(sched.levelId);
    if (!lvl || lvl.movesLimit !== sched.movesLimit) {
      movesMismatches++;
      fail(`movesLimit mismatch on ${sched.levelId}: levels=${lvl?.movesLimit} vs v2=${sched.movesLimit}`);
    }
    const counts = {};
    for (const ob of lvl?.obstacles ?? []) {
      counts[ob.type] = (counts[ob.type] ?? 0) + (Array.isArray(ob.cells) ? ob.cells.length : 1);
    }
    for (const g of lvl?.goals ?? []) {
      if (g.kind === 'clear_obstacle' && g.obstacle && (counts[g.obstacle] ?? 0) < g.target) {
        obstacleViolations++;
        fail(`Obstacle target exceeds board cells in ${sched.levelId}: ${g.obstacle}`);
      }
    }
  }
  if (movesMismatches === 0) pass('20/20 Match-3 stages have 0 movesLimit parity mismatch');
  if (obstacleViolations === 0) pass('All clear_obstacle targets <= actual board obstacle count');

  // 3. Interactions: 0 negative safe score, 0 free crimson HP heal, LIGHT vs SHADOW balance, loop caps
  let safeNegScores = 0;
  let crimsonHealsHp = 0;
  let soulAffectingCount = 0;

  for (const inter of v2.interactions) {
    if (inter.safe.score < 0) safeNegScores++;
    if (inter.crimson.hp > 0) crimsonHealsHp++;
    if (inter.soulAffecting) soulAffectingCount++;
    if (!inter.soulAffecting && inter.crimson.soul < 0) {
      fail(`Non-soulAffecting recipe ${inter.id} reduces soul!`);
    }
  }

  if (safeNegScores === 0) pass('0 negative scores across all 21 safe interactions');
  else fail(`Found ${safeNegScores} safe interactions with negative score`);

  if (crimsonHealsHp === 0) pass('0 free HP healing across all 21 crimson interactions');
  else fail(`Found ${crimsonHealsHp} crimson interactions healing HP`);

  if (soulAffectingCount === 5) pass('Exactly 5/21 interactions marked soulAffecting');
  else fail(`Expected 5 soulAffecting interactions, found ${soulAffectingCount}`);

  // Neutrality check: LIGHT+LIGHT vs SHADOW+SHADOW (no free soul on normal A+A, no negative score on SHADOW+SHADOW)
  const lightSelf = v2.interactions.find((i) => i.id === 'int_light_light');
  const shadowSelf = v2.interactions.find((i) => i.id === 'int_shadow_shadow');
  if (
    lightSelf &&
    shadowSelf &&
    lightSelf.safe.soul === 0 &&
    lightSelf.safe.fatigue > 0 &&
    shadowSelf.safe.score >= 0 &&
    shadowSelf.safe.sanity >= 0
  ) {
    pass('LIGHT+LIGHT vs SHADOW+SHADOW balanced (no unconditional dominance or shadow safe penalty)');
  } else {
    fail('LIGHT vs SHADOW neutrality check failed!');
  }

  // Loop-cap verification (mana / hp / fatigue / soul / knowledge)
  const waterEarth = v2.interactions.find((i) => i.id === 'int_water_earth');
  const waterWater = v2.interactions.find((i) => i.id === 'int_water_water');
  const waterAir = v2.interactions.find((i) => i.id === 'int_water_air');
  const loopCapsOk =
    waterEarth?.safe.perLevelEffectCap === 2 &&
    waterEarth?.crimson.hp < 0 &&
    waterWater?.safe.extraMoveCapPerLevel === 1 &&
    waterAir?.safe.extraMoveCapPerLevel === 1 &&
    lightSelf?.requireMatchSizeForSoulBonus === 5 &&
    lightSelf?.fiveMatchBonus?.perLevelCap === 1 &&
    v2.meta.knowledgeFromSpellsOncePerLevel === true;

  if (loopCapsOk) {
    pass('Zero infinite resource loops (mana/hp/fatigue/soul/knowledge caps verified)');
  } else {
    fail('One or more resource loop caps missing in v2_core.json!');
  }

  return { failures, levelById };
}

function main() {
  const boardsPerStage = parseBoardsArg();
  const v2 = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src/data/v2_core.json'), 'utf8'));
  const levels = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src/data/levels.json'), 'utf8'));

  const { failures, levelById } = auditV2CoreAndLevels(v2, levels);

  console.log(`\n=== Monte Carlo Match-3 Board Simulation (${boardsPerStage.toLocaleString()} boards/stage x ${v2.worldElementSchedule.length} stages) ===`);
  console.log('Stage  | K | Moves | Locks | avgMoves | deadlock% | 4+/5-match% | Status');
  console.log('-------+---+-------+-------+----------+-----------+-------------+-------');

  let minAvgMoves = Infinity;
  let maxDeadlockPct = 0;

  v2.worldElementSchedule.forEach((sched, idx) => {
    const level = levelById.get(sched.levelId);
    const seed = 0x56320001 + idx * 7919;
    const stats = simulateStage(sched, level, boardsPerStage, seed);
    minAvgMoves = Math.min(minAvgMoves, stats.avgMoves);
    maxDeadlockPct = Math.max(maxDeadlockPct, stats.deadlockRatePct);

    const ok = stats.avgMoves >= 8 && stats.deadlockRatePct < 1.0;
    if (!ok) {
      failures.push(
        `Stage ${stats.levelId} failed thresholds: avgMoves=${stats.avgMoves.toFixed(2)}, deadlock=${stats.deadlockRatePct.toFixed(3)}%`
      );
    }

    console.log(
      `${stats.levelId.padEnd(6)} | ${String(stats.elements).padStart(1)} | ${String(stats.movesLimit).padStart(5)} | ${String(stats.locks).padStart(5)} | ${stats.avgMoves.toFixed(2).padStart(8)} | ${(stats.deadlockRatePct.toFixed(3) + '%').padStart(9)} | ${(stats.special45RatePct.toFixed(2) + '%').padStart(11)} | ${ok ? 'PASS' : 'FAIL'}`
    );
  });

  console.log('-------+---+-------+-------+----------+-----------+-------------+-------');
  console.log(
    `Summary: min avgMoves = ${minAvgMoves.toFixed(2)} (target >= 8.00) | max deadlockRate = ${maxDeadlockPct.toFixed(3)}% (target < 1.00%)`
  );

  if (failures.length > 0) {
    console.error(`\nSIMULATION FAILED (${failures.length} issues):`);
    for (const f of failures) console.error(' -', f);
    process.exit(1);
  }
  console.log('\nALL BALANCE & MONTE CARLO CHECKS PASSED!');
}

main();
