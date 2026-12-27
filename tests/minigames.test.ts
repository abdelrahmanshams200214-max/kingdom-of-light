import { describe, expect, it } from 'vitest';
import {
  analyzeChainCrossings,
  computeSocketPositions,
  evaluateClinicPreservation,
  swapSocketEndpoints,
  type ChainEdge
} from '../src/minigames/math/chainGeometry';
import { ChalkStrokeBuilder } from '../src/minigames/math/chalkGeometry';
import { DigGrid } from '../src/minigames/math/digGrid';
import { MirrorGrid } from '../src/minigames/math/mirrorGrid';

describe('chalkGeometry (w1_mg1 ProtectDraw)', () => {
  it('rejects points inside protected target/spawner zones and enforces minAcceptLength=28 & maxChalkLength=400', () => {
    const builder = new ChalkStrokeBuilder({
      minSegmentLength: 14,
      maxChalkLength: 400,
      minAcceptLength: 28,
      protectedZones: [
        { x: 180, y: 460, radius: 28 },
        { x: 180, y: 130, radius: 26 }
      ]
    });

    // Reject inside target (180, 460) and spawner (180, 130)
    expect(builder.tryAddPoint({ x: 180, y: 460 }).reason).toBe('forbidden_zone');
    expect(builder.tryAddPoint({ x: 185, y: 135 }).reason).toBe('forbidden_zone');

    // Valid short stroke < 28px is NOT accepted
    expect(builder.tryAddPoint({ x: 80, y: 380 }).added).toBe(true);
    expect(builder.tryAddPoint({ x: 85, y: 380 }).reason).toBe('too_short');
    expect(builder.tryAddPoint({ x: 100, y: 380 }).added).toBe(true);
    expect(builder.getTotalLength()).toBe(20);
    expect(builder.isAcceptableStroke()).toBe(false);

    // Extending past 28px makes it acceptable
    expect(builder.tryAddPoint({ x: 120, y: 380 }).added).toBe(true);
    expect(builder.getTotalLength()).toBe(40);
    expect(builder.isAcceptableStroke()).toBe(true);

    // Enforces strict 400px ceiling
    builder.reset();
    builder.tryAddPoint({ x: 40, y: 300 });
    for (let i = 1; i <= 30; i++) {
      builder.tryAddPoint({ x: 40 + (i % 10) * 28, y: 300 + Math.floor(i / 10) * 28 });
    }
    expect(builder.getTotalLength()).toBeLessThanOrEqual(400);
    expect(builder.getRemainingChalk()).toBeGreaterThanOrEqual(0);
  });
});

describe('digGrid (w2_mg1 DigPath)', () => {
  it('carves exact cells within brushRadius=26 on 18px grid and safely clamps out-of-bounds', () => {
    const grid = new DigGrid({
      minX: 36,
      maxX: 324,
      minY: 160,
      maxY: 500,
      cellSize: 18,
      preClearedZones: [{ x: 135, y: 270, radius: 16 }]
    });

    expect(grid.cols).toBe(16);
    expect(grid.rows).toBe(18);
    const before = grid.getFilledCount();
    expect(before).toBeLessThan(grid.getTotalCells());

    // Carve right in the center (180, 220) with brushRadius 26
    const carved = grid.carveCircle(180, 220, 26);
    expect(carved.length).toBeGreaterThanOrEqual(4);
    for (const c of carved) {
      expect(Math.hypot(c.x - 180, c.y - 220)).toBeLessThanOrEqual(26);
      expect(grid.isFilled(c.row, c.col)).toBe(false);
    }
    expect(grid.getFilledCount()).toBe(before - carved.length);

    // Out-of-bounds queries safely return [] without throwing
    expect(grid.carveCircle(-200, -200, 26)).toEqual([]);
    expect(grid.carveCircle(999, 999, 26)).toEqual([]);
  });
});

describe('chainGeometry (w3_mg1 TangledChains)', () => {
  it('counts 6 crossings, tracks clinic role preservation within target, and allows winning even when moves exceed target', () => {
    const sockets = computeSocketPositions(8, 180, 340, 128);
    expect(sockets).toHaveLength(8);

    const initialChains: ChainEdge[] = [
      { id: 'c1', startSocket: 0, endSocket: 4, role: 'clinic' },
      { id: 'c2', startSocket: 1, endSocket: 5, role: 'reserve' },
      { id: 'c3', startSocket: 2, endSocket: 6, role: 'reserve' },
      { id: 'c4', startSocket: 3, endSocket: 7, role: 'reserve' }
    ];

    const initialAnalysis = analyzeChainCrossings(initialChains, sockets);
    expect(initialAnalysis.totalCrossings).toBe(6);
    expect(initialAnalysis.crossedChainIds.size).toBe(4);
    expect(initialAnalysis.clinicCrossed).toBe(true);

    // Reject collapsing a chain onto itself (swapping 0 with 4 on c1)
    expect(swapSocketEndpoints(initialChains, 0, 4).swapped).toBe(false);

    // Untangle by swapping occupied sockets into non-crossing adjacent chords (0-1, 2-3, 4-5, 6-7):
    // Step 1: swap socket 4 (c1.end) with socket 1 (c2.start) -> c1: 0-1, c2: 4-5
    const step1 = swapSocketEndpoints(initialChains, 4, 1);
    expect(step1.swapped).toBe(true);
    // Step 2: swap socket 6 (c3.end) with socket 3 (c4.start) -> c3: 2-3, c4: 6-7
    const step2 = swapSocketEndpoints(step1.chains, 6, 3);
    expect(step2.swapped).toBe(true);

    const solvedAnalysis = analyzeChainCrossings(step2.chains, sockets);
    expect(solvedAnalysis.totalCrossings).toBe(0);
    expect(solvedAnalysis.crossedChainIds.size).toBe(0);
    expect(solvedAnalysis.clinicCrossed).toBe(false);

    // Within target (2 <= 8): clinic preserved!
    const preserved = evaluateClinicPreservation(step2.chains, sockets, 2, 8);
    expect(preserved).toEqual({
      allUntangled: true,
      clinicUntangled: true,
      withinMoveTarget: true,
      clinicPreserved: true
    });

    // Exceeding move target (11 > 8): STILL untangled (win proceeds to w3_choice!), ONLY clinicPreserved is false!
    const overTarget = evaluateClinicPreservation(step2.chains, sockets, 11, 8);
    expect(overTarget).toEqual({
      allUntangled: true,
      clinicUntangled: true,
      withinMoveTarget: false,
      clinicPreserved: false
    });
  });
});

describe('mirrorGrid (w4_mg1 MirrorTrap)', () => {
  it('splits arena with sealed lines, captures unreachable side via Flood Fill, and triggers win at <= 25%', () => {
    const grid = new MirrorGrid({ x: 24, y: 140, width: 312, height: 390 }, 26, 32, 25);
    expect(grid.getFreeAreaPercent()).toBe(100);

    // Seal vertical midline at col=13 (rows 1..30) with shard on the left side (row=10, col=5)
    const verticalLine = [];
    for (let r = 1; r <= 30; r++) verticalLine.push({ row: r, col: 13 });
    const cut1 = grid.commitLineAndFloodFill(verticalLine, { row: 10, col: 5 });

    expect(cut1.newlyCapturedCells.length).toBeGreaterThan(300);
    expect(cut1.freeAreaPercent).toBeLessThanOrEqual(52);
    expect(cut1.freeAreaPercent).toBeGreaterThan(40);
    expect(cut1.isWin).toBe(false);
    // Right-side cell must now be captured purified mirror (state === 2)
    expect(grid.cells[10][20]).toBe(2);

    // Seal horizontal midline at row=16 (cols 1..12) with shard in upper-left (row=8, col=5)
    const horizontalLine = [];
    for (let c = 1; c <= 12; c++) horizontalLine.push({ row: 16, col: c });
    const cut2 = grid.commitLineAndFloodFill(horizontalLine, { row: 8, col: 5 });

    expect(cut2.newlyCapturedCells.length).toBeGreaterThan(150);
    expect(cut2.freeAreaPercent).toBeLessThanOrEqual(25);
    expect(cut2.isWin).toBe(true);
    expect(grid.cells[24][5]).toBe(2);
  });
});
