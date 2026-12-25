import type {
  ElementType,
  LevelObstacleEntry,
  ObstacleType,
  SpecialType,
  SpellBoardEffect
} from '../../types/gameTypes';
import { WeightedSpawner } from './WeightedSpawner';

export interface GridPos {
  row: number;
  col: number;
}

export interface Piece {
  id: number;
  element: ElementType;
  special: SpecialType;
}

export interface Cell {
  row: number;
  col: number;
  playable: boolean;
  obstacle: ObstacleType;
  initialObstacle: ObstacleType;
  isQuestionBox: boolean;
  questionBoxHits: number;
  questionBoxRequired: number;
  piece: Piece | null;
}

export type MatchShape = 'line3' | 'line4_h' | 'line4_v' | 'lt' | 'line5';

export interface MatchCluster {
  element: ElementType;
  cells: GridPos[];
  shape: MatchShape;
  maxRunLength: number;
  spawnSpecial: SpecialType;
  spawnPos: GridPos;
}

export type SpecialComboKind =
  | 'striped_striped'
  | 'striped_wrapped'
  | 'wrapped_wrapped'
  | 'color_bomb_striped'
  | 'color_bomb_wrapped'
  | 'color_bomb_color_bomb'
  | 'color_bomb_single'
  | 'special_element_swap';

export interface ValidMove {
  from: GridPos;
  to: GridPos;
  priority: number;
  elements: ElementType[];
  involvesBlood: boolean;
  isSpecialCombo: boolean;
}

export interface ClearedPieceRecord {
  row: number;
  col: number;
  pieceId: number;
  element: ElementType;
  special: SpecialType;
}

export interface DamagedObstacleRecord {
  row: number;
  col: number;
  prev: ObstacleType;
  next: ObstacleType;
}

export interface FallRecord {
  pieceId: number;
  element: ElementType;
  special: SpecialType;
  fromRow: number;
  toRow: number;
  col: number;
}

export interface SpawnRecord {
  pieceId: number;
  element: ElementType;
  special: SpecialType;
  row: number;
  col: number;
  spawnOffsetRows: number;
}

export interface QuestionBoxHitRecord {
  hitNumber: number;
  required: number;
  broken: boolean;
  pos: GridPos;
}

export interface ResolutionStep {
  comboStep: number;
  clearedCells: ClearedPieceRecord[];
  spawnedSpecials: Array<{ row: number; col: number; piece: Piece }>;
  damagedObstacles: DamagedObstacleRecord[];
  questionBoxHit: QuestionBoxHitRecord | null;
  matches: MatchCluster[];
  specialComboType: SpecialComboKind | null;
  primaryElement: ElementType | null;
  maxMatchLength: number;
  hasLTShape: boolean;
  scoreFromMatches: number;
  falls: FallRecord[];
  spawns: SpawnRecord[];
  collectedByElement: Partial<Record<ElementType, number>>;
  clearedObstaclesByType: Partial<Record<ObstacleType, number>>;
}

export interface SwapResolutionResult {
  valid: boolean;
  from: GridPos;
  to: GridPos;
  steps: ResolutionStep[];
  shuffled: boolean;
  swappedElements: [ElementType, ElementType] | null;
  directSpellPair: [ElementType, ElementType] | null;
  primaryElement: ElementType | null;
  maxMatchLength: number;
  hasLTShape: boolean;
  totalScoreFromMatches: number;
  totalCollectedByElement: Partial<Record<ElementType, number>>;
  totalClearedObstaclesByType: Partial<Record<ObstacleType, number>>;
  questionBoxHitsInMove: QuestionBoxHitRecord[];
}

export interface SpellBoardEffectResult {
  effect: SpellBoardEffect;
  clearedCells: ClearedPieceRecord[];
  frozenCells: GridPos[];
  unlockedCells: GridPos[];
  purifiedCells: Array<{ row: number; col: number; newElement: ElementType }>;
  damagedObstacles: DamagedObstacleRecord[];
  questionBoxHit: QuestionBoxHitRecord | null;
  cascadeSteps: ResolutionStep[];
  shuffled: boolean;
  collectedByElement: Partial<Record<ElementType, number>>;
  clearedObstaclesByType: Partial<Record<ObstacleType, number>>;
}

export interface BoardInitConfig {
  rows?: number;
  cols?: number;
  obstacles?: LevelObstacleEntry[];
  hasQuestionBox?: boolean;
  questionBoxPos?: GridPos;
  questionBoxHitsRequired?: number;
}

const MAX_CASCADE_STEPS = 40;
const BASE_PIECE_SCORE = 30;

function posKey(row: number, col: number): string {
  return `${row},${col}`;
}

export class BoardModel {
  public readonly rows: number;
  public readonly cols: number;
  public readonly grid: Cell[][];
  private readonly spawner: WeightedSpawner;
  private nextPieceId = 1;
  private questionBoxPos: GridPos | null = null;

  constructor(spawner: WeightedSpawner, config: BoardInitConfig = {}) {
    this.rows = config.rows ?? 8;
    this.cols = config.cols ?? 8;
    this.spawner = spawner;
    this.grid = [];
    this.initBoard(config);
  }

  public initBoard(config: BoardInitConfig = {}): void {
    this.grid.length = 0;
    this.questionBoxPos = null;

    for (let r = 0; r < this.rows; r++) {
      const rowCells: Cell[] = [];
      for (let c = 0; c < this.cols; c++) {
        rowCells.push({
          row: r,
          col: c,
          playable: true,
          obstacle: 'none',
          initialObstacle: 'none',
          isQuestionBox: false,
          questionBoxHits: 0,
          questionBoxRequired: 0,
          piece: null
        });
      }
      this.grid.push(rowCells);
    }

    // Apply obstacles supporting both { type, cells: [r,c][] } and { row, col, type }
    if (config.obstacles) {
      for (const entry of config.obstacles) {
        if ('cells' in entry && Array.isArray(entry.cells)) {
          for (const [r, c] of entry.cells) {
            if (this.inBounds(r, c)) {
              this.grid[r][c].obstacle = entry.type;
              this.grid[r][c].initialObstacle = entry.type;
            }
          }
        } else if ('row' in entry && 'col' in entry) {
          if (this.inBounds(entry.row, entry.col)) {
            this.grid[entry.row][entry.col].obstacle = entry.type;
            this.grid[entry.row][entry.col].initialObstacle = entry.type;
          }
        }
      }
    }

    // Place ? box if present
    if (config.hasQuestionBox && config.questionBoxPos) {
      const { row, col } = config.questionBoxPos;
      if (this.inBounds(row, col)) {
        const cell = this.grid[row][col];
        cell.isQuestionBox = true;
        cell.questionBoxHits = 0;
        cell.questionBoxRequired = config.questionBoxHitsRequired ?? 3;
        cell.obstacle = 'none';
        cell.piece = null;
        this.questionBoxPos = { row, col };
      }
    }

    // Populate initial board with zero immediate matches
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (!cell.playable || cell.isQuestionBox) continue;

        const exclude = new Set<ElementType>();
        if (
          c >= 2 &&
          this.grid[r][c - 1].piece &&
          this.grid[r][c - 2].piece &&
          this.grid[r][c - 1].piece!.element === this.grid[r][c - 2].piece!.element
        ) {
          exclude.add(this.grid[r][c - 1].piece!.element);
        }
        if (
          r >= 2 &&
          this.grid[r - 1][c].piece &&
          this.grid[r - 2][c].piece &&
          this.grid[r - 1][c].piece!.element === this.grid[r - 2][c].piece!.element
        ) {
          exclude.add(this.grid[r - 1][c].piece!.element);
        }

        cell.piece = this.createPiece(this.spawner.spawnElement({ exclude }), 'none');
      }
    }

    if (this.findValidMoves().length === 0) {
      this.smartShuffle();
    }
  }

  public getSpawner(): WeightedSpawner {
    return this.spawner;
  }

  public inBounds(row: number, col: number): boolean {
    return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
  }

  public getCell(row: number, col: number): Cell | null {
    return this.inBounds(row, col) ? this.grid[row][col] : null;
  }

  public getQuestionBoxCell(): Cell | null {
    if (!this.questionBoxPos) return null;
    const cell = this.grid[this.questionBoxPos.row][this.questionBoxPos.col];
    return cell.isQuestionBox ? cell : null;
  }

  public createPiece(element: ElementType, special: SpecialType = 'none'): Piece {
    return {
      id: this.nextPieceId++,
      element,
      special
    };
  }

  public setPieceForTest(row: number, col: number, element: ElementType, special: SpecialType = 'none'): void {
    const cell = this.getCell(row, col);
    if (!cell || cell.isQuestionBox) return;
    cell.piece = this.createPiece(element, special);
  }

  public setObstacleForTest(row: number, col: number, obstacle: ObstacleType): void {
    const cell = this.getCell(row, col);
    if (!cell || cell.isQuestionBox) return;
    cell.obstacle = obstacle;
    cell.initialObstacle = obstacle;
  }

  public canSwap(a: GridPos, b: GridPos): boolean {
    if (!this.inBounds(a.row, a.col) || !this.inBounds(b.row, b.col)) return false;
    const dist = Math.abs(a.row - b.row) + Math.abs(a.col - b.col);
    if (dist !== 1) return false;

    const ca = this.grid[a.row][a.col];
    const cb = this.grid[b.row][b.col];
    if (!ca.playable || !cb.playable) return false;
    if (ca.isQuestionBox || cb.isQuestionBox) return false;
    if (ca.obstacle === 'lock' || cb.obstacle === 'lock') return false;
    if (!ca.piece || !cb.piece) return false;

    return true;
  }

  public findMatches(preferredPositions: GridPos[] = []): MatchCluster[] {
    interface Run {
      element: ElementType;
      cells: GridPos[];
      orientation: 'h' | 'v';
    }

    const runs: Run[] = [];

    // Horizontal runs
    for (let r = 0; r < this.rows; r++) {
      let c = 0;
      while (c < this.cols) {
        const piece = this.grid[r][c].piece;
        if (!piece || this.grid[r][c].isQuestionBox || piece.special === 'color_bomb') {
          c += 1;
          continue;
        }
        let end = c + 1;
        while (
          end < this.cols &&
          this.grid[r][end].piece !== null &&
          !this.grid[r][end].isQuestionBox &&
          this.grid[r][end].piece!.special !== 'color_bomb' &&
          this.grid[r][end].piece!.element === piece.element
        ) {
          end += 1;
        }
        if (end - c >= 3) {
          const cells: GridPos[] = [];
          for (let k = c; k < end; k++) cells.push({ row: r, col: k });
          runs.push({ element: piece.element, cells, orientation: 'h' });
        }
        c = end;
      }
    }

    // Vertical runs
    for (let c = 0; c < this.cols; c++) {
      let r = 0;
      while (r < this.rows) {
        const piece = this.grid[r][c].piece;
        if (!piece || this.grid[r][c].isQuestionBox || piece.special === 'color_bomb') {
          r += 1;
          continue;
        }
        let end = r + 1;
        while (
          end < this.rows &&
          this.grid[end][c].piece !== null &&
          !this.grid[end][c].isQuestionBox &&
          this.grid[end][c].piece!.special !== 'color_bomb' &&
          this.grid[end][c].piece!.element === piece.element
        ) {
          end += 1;
        }
        if (end - r >= 3) {
          const cells: GridPos[] = [];
          for (let k = r; k < end; k++) cells.push({ row: k, col: c });
          runs.push({ element: piece.element, cells, orientation: 'v' });
        }
        r = end;
      }
    }

    if (runs.length === 0) return [];

    // Merge intersecting runs of the same element using Union-Find / BFS
    const visited = new Array<boolean>(runs.length).fill(false);
    const runKeySets = runs.map((run) => new Set(run.cells.map((p) => posKey(p.row, p.col))));
    const clusters: MatchCluster[] = [];

    for (let i = 0; i < runs.length; i++) {
      if (visited[i]) continue;
      visited[i] = true;
      const queue = [i];
      const groupIndices = [i];

      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (let j = 0; j < runs.length; j++) {
          if (visited[j] || runs[j].element !== runs[cur].element) continue;
          let overlaps = false;
          for (const k of runKeySets[cur]) {
            if (runKeySets[j].has(k)) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) {
            visited[j] = true;
            queue.push(j);
            groupIndices.push(j);
          }
        }
      }

      const cellMap = new Map<string, GridPos>();
      let hasH = false;
      let hasV = false;
      let maxRunLength = 0;
      let intersectionPos: GridPos | null = null;
      const hitCounts = new Map<string, number>();

      for (const idx of groupIndices) {
        const run = runs[idx];
        if (run.orientation === 'h') hasH = true;
        else hasV = true;
        maxRunLength = Math.max(maxRunLength, run.cells.length);
        for (const p of run.cells) {
          const k = posKey(p.row, p.col);
          cellMap.set(k, p);
          const count = (hitCounts.get(k) ?? 0) + 1;
          hitCounts.set(k, count);
          if (count >= 2 && !intersectionPos) {
            intersectionPos = p;
          }
        }
      }

      const cells = Array.from(cellMap.values());
      let shape: MatchShape = 'line3';
      let spawnSpecial: SpecialType = 'none';

      if (maxRunLength >= 5) {
        shape = 'line5';
        spawnSpecial = 'color_bomb';
      } else if (hasH && hasV) {
        shape = 'lt';
        spawnSpecial = 'wrapped';
      } else if (maxRunLength === 4) {
        shape = hasH ? 'line4_h' : 'line4_v';
        spawnSpecial = hasH ? 'striped_h' : 'striped_v';
      }

      // Choose spawn position: prefer player-swapped position, else intersection, else center of cluster
      let spawnPos = cells[Math.floor(cells.length / 2)];
      if (intersectionPos) {
        spawnPos = intersectionPos;
      }
      for (const pref of preferredPositions) {
        if (cellMap.has(posKey(pref.row, pref.col))) {
          spawnPos = pref;
          break;
        }
      }

      clusters.push({
        element: runs[i].element,
        cells,
        shape,
        maxRunLength,
        spawnSpecial,
        spawnPos
      });
    }

    return clusters;
  }

  public findValidMoves(): ValidMove[] {
    const moves: ValidMove[] = [];

    const checkPair = (a: GridPos, b: GridPos) => {
      if (!this.canSwap(a, b)) return;
      const ca = this.grid[a.row][a.col];
      const cb = this.grid[b.row][b.col];
      const pa = ca.piece!;
      const pb = cb.piece!;

      const isBothSpecial = pa.special !== 'none' && pb.special !== 'none';
      const isColorBomb = pa.special === 'color_bomb' || pb.special === 'color_bomb';
      const isSpecialElementPair =
        (pa.special !== 'none' || pb.special !== 'none') && pa.element !== pb.element;

      if (isBothSpecial || isColorBomb || isSpecialElementPair) {
        moves.push({
          from: a,
          to: b,
          priority: isBothSpecial || isColorBomb ? 100 : 75,
          elements: [pa.element, pb.element],
          involvesBlood: pa.element === 'BLOOD_SIGIL' || pb.element === 'BLOOD_SIGIL',
          isSpecialCombo: true
        });
        return;
      }

      // Temporary swap in memory
      ca.piece = pb;
      cb.piece = pa;
      const matches = this.findMatches([a, b]);
      ca.piece = pa;
      cb.piece = pb;

      if (matches.length > 0) {
        let priority = 30;
        let involvesBlood = false;
        const elements: ElementType[] = [];

        for (const m of matches) {
          elements.push(m.element);
          if (m.element === 'BLOOD_SIGIL') involvesBlood = true;
          if (m.shape === 'line5') priority = Math.max(priority, 85);
          else if (m.shape === 'lt') priority = Math.max(priority, 68);
          else if (m.shape === 'line4_h' || m.shape === 'line4_v') priority = Math.max(priority, 52);
        }

        moves.push({
          from: a,
          to: b,
          priority,
          elements,
          involvesBlood,
          isSpecialCombo: false
        });
      }
    };

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (c + 1 < this.cols) checkPair({ row: r, col: c }, { row: r, col: c + 1 });
        if (r + 1 < this.rows) checkPair({ row: r, col: c }, { row: r + 1, col: c });
      }
    }

    moves.sort((x, y) => y.priority - x.priority);
    return moves;
  }

  public executeSwap(from: GridPos, to: GridPos): SwapResolutionResult {
    const emptyResult: SwapResolutionResult = {
      valid: false,
      from,
      to,
      steps: [],
      shuffled: false,
      swappedElements: null,
      directSpellPair: null,
      primaryElement: null,
      maxMatchLength: 0,
      hasLTShape: false,
      totalScoreFromMatches: 0,
      totalCollectedByElement: {},
      totalClearedObstaclesByType: {},
      questionBoxHitsInMove: []
    };

    if (!this.canSwap(from, to)) return emptyResult;

    const ca = this.grid[from.row][from.col];
    const cb = this.grid[to.row][to.col];
    const pa = ca.piece!;
    const pb = cb.piece!;

    const swappedElements: [ElementType, ElementType] = [pa.element, pb.element];

    // Perform swap
    ca.piece = pb;
    cb.piece = pa;

    const comboKind = this.detectSpecialSwapKind(pa, pb);
    const initialMatches = comboKind ? [] : this.findMatches([to, from]);

    if (!comboKind && initialMatches.length === 0) {
      // Revert invalid swap
      ca.piece = pa;
      cb.piece = pb;
      return emptyResult;
    }

    const steps: ResolutionStep[] = [];
    let comboStep = 1;
    let directSpellPair: [ElementType, ElementType] | null = null;

    if (comboKind) {
      if (pa.element !== pb.element) {
        directSpellPair = [pa.element, pb.element];
      }
      const step = this.resolveSpecialComboStep(from, to, pb, pa, comboKind, comboStep);
      steps.push(step);
      comboStep += 1;
    } else {
      const step = this.resolveMatchStep(initialMatches, comboStep, null);
      steps.push(step);
      comboStep += 1;
    }

    // Resolve Cascades until stable
    while (comboStep <= MAX_CASCADE_STEPS) {
      const nextMatches = this.findMatches();
      if (nextMatches.length === 0) break;
      const step = this.resolveMatchStep(nextMatches, comboStep, null);
      steps.push(step);
      comboStep += 1;
    }

    let shuffled = false;
    if (this.findValidMoves().length === 0) {
      shuffled = this.smartShuffle();
    }

    const firstStep = steps[0];
    const totalCollectedByElement: Partial<Record<ElementType, number>> = {};
    const totalClearedObstaclesByType: Partial<Record<ObstacleType, number>> = {};
    const questionBoxHitsInMove: QuestionBoxHitRecord[] = [];
    let totalScoreFromMatches = 0;

    for (const s of steps) {
      totalScoreFromMatches += s.scoreFromMatches;
      for (const [el, count] of Object.entries(s.collectedByElement) as Array<[ElementType, number]>) {
        totalCollectedByElement[el] = (totalCollectedByElement[el] ?? 0) + count;
      }
      for (const [ob, count] of Object.entries(s.clearedObstaclesByType) as Array<[ObstacleType, number]>) {
        totalClearedObstaclesByType[ob] = (totalClearedObstaclesByType[ob] ?? 0) + count;
      }
      if (s.questionBoxHit) {
        questionBoxHitsInMove.push(s.questionBoxHit);
      }
    }

    return {
      valid: true,
      from,
      to,
      steps,
      shuffled,
      swappedElements,
      directSpellPair,
      primaryElement: firstStep?.primaryElement ?? pa.element,
      maxMatchLength: firstStep?.maxMatchLength ?? 3,
      hasLTShape: firstStep?.hasLTShape ?? false,
      totalScoreFromMatches,
      totalCollectedByElement,
      totalClearedObstaclesByType,
      questionBoxHitsInMove
    };
  }

  public applySpellBoardEffect(
    effect: SpellBoardEffect,
    anchorPos: GridPos = { row: 3, col: 3 },
    freezeCount = 0
  ): SpellBoardEffectResult {
    const clearedSet = new Set<string>();
    const frozenCells: GridPos[] = [];
    const unlockedCells: GridPos[] = [];
    const purifiedCells: Array<{ row: number; col: number; newElement: ElementType }> = [];
    const damagedObstacles: DamagedObstacleRecord[] = [];
    const clearedObstaclesByType: Partial<Record<ObstacleType, number>> = {};
    const collectedByElement: Partial<Record<ElementType, number>> = {};
    let doubleObstacleDamage = false;

    const addCellIfValid = (r: number, c: number) => {
      if (this.inBounds(r, c) && this.grid[r][c].playable) {
        clearedSet.add(posKey(r, c));
      }
    };

    const freezeRandomCells = (count: number, candidates?: GridPos[]) => {
      if (count <= 0) return;
      const pool: GridPos[] =
        candidates ??
        this.getAllPlayableCells()
          .filter((cell) => !cell.isQuestionBox && cell.obstacle === 'none' && cell.piece !== null)
          .map((cell) => ({ row: cell.row, col: cell.col }));

      const available = [...pool];
      for (let i = 0; i < count && available.length > 0; i++) {
        const idx = this.spawner.nextInt(available.length);
        const target = available.splice(idx, 1)[0];
        const cell = this.grid[target.row][target.col];
        if (cell.obstacle === 'none' && !cell.isQuestionBox) {
          cell.obstacle = 'ice_1';
          frozenCells.push({ row: target.row, col: target.col });
        }
      }
    };

    switch (effect) {
      case 'clear_cross': {
        for (let c = 0; c < this.cols; c++) addCellIfValid(anchorPos.row, c);
        for (let r = 0; r < this.rows; r++) addCellIfValid(r, anchorPos.col);
        break;
      }
      case 'clear_most_common': {
        const targetEl = this.findMostCommonElement();
        if (targetEl) {
          for (const cell of this.getAllPlayableCells()) {
            if (cell.piece?.element === targetEl) addCellIfValid(cell.row, cell.col);
          }
        }
        break;
      }
      case 'extra_move_and_freeze':
      case 'freeze_tiles': {
        freezeRandomCells(freezeCount);
        break;
      }
      case 'purify_blood_tile': {
        const bloodCells = this.getAllPlayableCells().filter((c) => c.piece?.element === 'BLOOD_SIGIL');
        if (bloodCells.length > 0) {
          const picked = bloodCells[this.spawner.nextInt(bloodCells.length)];
          const newEl: ElementType = this.spawner.nextInt(2) === 0 ? 'SUN_CIRCLE' : 'LEAF_DIAMOND';
          picked.piece = this.createPiece(newEl, 'none');
          purifiedCells.push({ row: picked.row, col: picked.col, newElement: newEl });
        }
        break;
      }
      case 'unlock_one': {
        const locked = this.getAllPlayableCells().filter((c) => c.obstacle === 'lock');
        if (locked.length > 0) {
          const picked = locked[this.spawner.nextInt(locked.length)];
          picked.obstacle = 'none';
          unlockedCells.push({ row: picked.row, col: picked.col });
          damagedObstacles.push({ row: picked.row, col: picked.col, prev: 'lock', next: 'none' });
          clearedObstaclesByType.lock = (clearedObstaclesByType.lock ?? 0) + 1;
        }
        break;
      }
      case 'unlock_all': {
        for (const cell of this.getAllPlayableCells()) {
          if (cell.obstacle === 'lock') {
            cell.obstacle = 'none';
            unlockedCells.push({ row: cell.row, col: cell.col });
            damagedObstacles.push({ row: cell.row, col: cell.col, prev: 'lock', next: 'none' });
            clearedObstaclesByType.lock = (clearedObstaclesByType.lock ?? 0) + 1;
          }
        }
        break;
      }
      case 'clear_row_and_freeze': {
        for (let c = 0; c < this.cols; c++) addCellIfValid(anchorPos.row, c);
        const edgeCandidates: GridPos[] = [];
        for (const dr of [-1, 1]) {
          const nr = anchorPos.row + dr;
          if (!this.inBounds(nr, 0)) continue;
          for (const nc of [0, this.cols - 1, 1, this.cols - 2]) {
            const cell = this.grid[nr][nc];
            if (cell.playable && !cell.isQuestionBox && cell.obstacle === 'none') {
              edgeCandidates.push({ row: nr, col: nc });
            }
          }
        }
        freezeRandomCells(freezeCount, edgeCandidates.length >= freezeCount ? edgeCandidates : undefined);
        break;
      }
      case 'clear_3x3':
      case 'clear_3x3_double_obstacle': {
        doubleObstacleDamage = effect === 'clear_3x3_double_obstacle';
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            addCellIfValid(anchorPos.row + dr, anchorPos.col + dc);
          }
        }
        break;
      }
      case 'clear_5x5': {
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            addCellIfValid(anchorPos.row + dr, anchorPos.col + dc);
          }
        }
        break;
      }
      case 'echo_score_bonus':
      case 'cancel_spell':
      case 'shadow_insight':
        break;
    }

    const clearedCells: ClearedPieceRecord[] = [];
    let questionBoxHit: QuestionBoxHitRecord | null = null;
    const cascadeSteps: ResolutionStep[] = [];
    let shuffled = false;

    if (clearedSet.size > 0) {
      this.expandChainedSpecials(clearedSet);
      questionBoxHit = this.tryDamageQuestionBox(clearedSet);

      for (const k of clearedSet) {
        const [r, c] = k.split(',').map(Number);
        const cell = this.grid[r][c];
        if (cell.isQuestionBox) continue;

        if (cell.obstacle !== 'none') {
          const prev = cell.obstacle;
          const layers = doubleObstacleDamage ? 2 : 1;
          const next = this.damageObstacleLayers(prev, layers);
          cell.obstacle = next;
          damagedObstacles.push({ row: r, col: c, prev, next });
          if (next === 'none') {
            const clearedKey = cell.initialObstacle === 'ice_2' ? 'ice_2' : prev;
            clearedObstaclesByType[clearedKey] = (clearedObstaclesByType[clearedKey] ?? 0) + 1;
            cell.initialObstacle = 'none';
          }
          if (prev === 'lock' && !doubleObstacleDamage) {
            continue;
          }
        }

        if (cell.piece) {
          clearedCells.push({
            row: r,
            col: c,
            pieceId: cell.piece.id,
            element: cell.piece.element,
            special: cell.piece.special
          });
          collectedByElement[cell.piece.element] = (collectedByElement[cell.piece.element] ?? 0) + 1;
          cell.piece = null;
        }
      }

      const { falls, spawns } = this.applyGravityAndRefill();
      if (falls.length > 0 || spawns.length > 0) {
        // Resolve any cascades triggered by the spell blast
        let stepNum = 1;
        while (stepNum <= MAX_CASCADE_STEPS) {
          const matches = this.findMatches();
          if (matches.length === 0) break;
          const step = this.resolveMatchStep(matches, stepNum, null);
          cascadeSteps.push(step);
          for (const [el, count] of Object.entries(step.collectedByElement) as Array<[ElementType, number]>) {
            collectedByElement[el] = (collectedByElement[el] ?? 0) + count;
          }
          for (const [ob, count] of Object.entries(step.clearedObstaclesByType) as Array<[ObstacleType, number]>) {
            clearedObstaclesByType[ob] = (clearedObstaclesByType[ob] ?? 0) + count;
          }
          stepNum += 1;
        }
      }

      if (this.findValidMoves().length === 0) {
        shuffled = this.smartShuffle();
      }
    }

    return {
      effect,
      clearedCells,
      frozenCells,
      unlockedCells,
      purifiedCells,
      damagedObstacles,
      questionBoxHit,
      cascadeSteps,
      shuffled,
      collectedByElement,
      clearedObstaclesByType
    };
  }

  public purifyAllBloodTiles(): Array<{ row: number; col: number; newElement: ElementType }> {
    const converted: Array<{ row: number; col: number; newElement: ElementType }> = [];
    for (const cell of this.getAllPlayableCells()) {
      if (cell.piece?.element === 'BLOOD_SIGIL') {
        const newElement: ElementType =
          (cell.row + cell.col) % 2 === 0 ? 'SUN_CIRCLE' : 'LEAF_DIAMOND';
        cell.piece = this.createPiece(newElement, cell.piece.special);
        converted.push({ row: cell.row, col: cell.col, newElement });
      }
    }
    return converted;
  }

  public injectBloodSigils(count = 6): GridPos[] {
    const candidates = this.getAllPlayableCells().filter(
      (c) =>
        !c.isQuestionBox &&
        c.obstacle === 'none' &&
        c.piece !== null &&
        c.piece.special === 'none' &&
        c.piece.element !== 'BLOOD_SIGIL'
    );
    const placed: GridPos[] = [];
    const pool = [...candidates];

    for (let i = 0; i < count && pool.length > 0; i++) {
      const idx = this.spawner.nextInt(pool.length);
      const cell = pool.splice(idx, 1)[0];
      const prev = cell.piece!;
      cell.piece = this.createPiece('BLOOD_SIGIL', 'none');
      if (this.findMatches().length > 0) {
        // Avoid accidental instant 3-in-a-row on injection
        cell.piece = prev;
      } else {
        placed.push({ row: cell.row, col: cell.col });
      }
    }
    return placed;
  }

  public smartShuffle(): boolean {
    const movableCells = this.getAllPlayableCells().filter(
      (c) => !c.isQuestionBox && c.obstacle !== 'lock' && c.piece !== null
    );
    if (movableCells.length < 3) return false;

    const pieces = movableCells.map((c) => c.piece!);

    // Up to 30 Fisher-Yates attempts for matches === 0 && validMoves >= 1
    for (let attempt = 0; attempt < 30; attempt++) {
      for (let i = pieces.length - 1; i > 0; i--) {
        const j = this.spawner.nextInt(i + 1);
        const tmp = pieces[i];
        pieces[i] = pieces[j];
        pieces[j] = tmp;
      }

      for (let i = 0; i < movableCells.length; i++) {
        movableCells[i].piece = pieces[i];
      }

      if (this.findMatches().length === 0 && this.findValidMoves().length >= 1) {
        return true;
      }
    }

    // Guaranteed fallback: craft a clean 1-swap pattern without overwriting any special pieces
    const fallbackElement = this.spawner.getEffectiveElements()[0];
    const pattern = this.findGuaranteedSwapPattern();
    if (!pattern) {
      return false;
    }

    const { matchCells: [p1, p2, p3], bridgeCell } = pattern;
    const others = this.spawner.getEffectiveElements().filter((e) => e !== fallbackElement);
    const safeAlt = others[0] ?? 'LEAF_DIAMOND';

    this.grid[p1.row][p1.col].piece = this.createPiece(fallbackElement, 'none');
    this.grid[p2.row][p2.col].piece = this.createPiece(fallbackElement, 'none');
    this.grid[p3.row][p3.col].piece = this.createPiece(fallbackElement, 'none');
    this.grid[bridgeCell.row][bridgeCell.col].piece = this.createPiece(safeAlt, 'none');

    // Break any accidental immediate matches without touching pattern cells or special pieces
    for (const match of this.findMatches()) {
      for (const mc of match.cells) {
        const isReserved =
          (p1.row === mc.row && p1.col === mc.col) ||
          (p2.row === mc.row && p2.col === mc.col) ||
          (p3.row === mc.row && p3.col === mc.col) ||
          (bridgeCell.row === mc.row && bridgeCell.col === mc.col);
        const existingPiece = this.grid[mc.row][mc.col].piece;
        if (!isReserved && existingPiece && existingPiece.special === 'none') {
          const replacement =
            existingPiece.element === safeAlt
              ? (others[1] ?? fallbackElement)
              : safeAlt;
          this.grid[mc.row][mc.col].piece = this.createPiece(replacement, 'none');
        }
      }
    }

    return this.findValidMoves().length >= 1;
  }

  private findGuaranteedSwapPattern(): {
    matchCells: [GridPos, GridPos, GridPos];
    bridgeCell: GridPos;
  } | null {
    // Strictly select normal movable cells (special === 'none') so special pieces are NEVER overwritten
    const isNormalMovable = (r: number, c: number) =>
      this.inBounds(r, c) &&
      this.grid[r][c].playable &&
      !this.grid[r][c].isQuestionBox &&
      this.grid[r][c].obstacle !== 'lock' &&
      this.grid[r][c].piece !== null &&
      this.grid[r][c].piece!.special === 'none';

    const tryPattern = (
      p1: GridPos,
      p2: GridPos,
      bridgeCell: GridPos,
      p3: GridPos
    ): { matchCells: [GridPos, GridPos, GridPos]; bridgeCell: GridPos } | null => {
      if (
        isNormalMovable(p1.row, p1.col) &&
        isNormalMovable(p2.row, p2.col) &&
        isNormalMovable(bridgeCell.row, bridgeCell.col) &&
        isNormalMovable(p3.row, p3.col)
      ) {
        return { matchCells: [p1, p2, p3], bridgeCell };
      }
      return null;
    };

    // Search all 16 valid 1-swap match-3 geometries across horizontal & vertical axes:
    // - 8 L/T corner-step patterns + 4 middle-T patterns + 4 inline I-gap (X X _ X / X _ X X) patterns
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        // Horizontal line [ (r,c), (r,c+1), (r,c+2) ]
        if (c + 2 < this.cols) {
          const left = { row: r, col: c };
          const mid = { row: r, col: c + 1 };
          const right = { row: r, col: c + 2 };

          // Swap into right slot (r, c+2) from above, below, or inline right (X X _ X)
          for (const p3 of [
            { row: r - 1, col: c + 2 },
            { row: r + 1, col: c + 2 },
            { row: r, col: c + 3 }
          ]) {
            const hit = tryPattern(left, mid, right, p3);
            if (hit) return hit;
          }

          // Swap into left slot (r, c) from above, below, or inline left (X _ X X)
          for (const p3 of [
            { row: r - 1, col: c },
            { row: r + 1, col: c },
            { row: r, col: c - 1 }
          ]) {
            const hit = tryPattern(mid, right, left, p3);
            if (hit) return hit;
          }

          // Swap into middle slot (r, c+1) from above or below (X _ X with T-stem)
          for (const p3 of [
            { row: r - 1, col: c + 1 },
            { row: r + 1, col: c + 1 }
          ]) {
            const hit = tryPattern(left, right, mid, p3);
            if (hit) return hit;
          }
        }

        // Vertical line [ (r,c), (r+1,c), (r+2,c) ]
        if (r + 2 < this.rows) {
          const top = { row: r, col: c };
          const mid = { row: r + 1, col: c };
          const bot = { row: r + 2, col: c };

          // Swap into bottom slot (r+2, c) from left, right, or inline down
          for (const p3 of [
            { row: r + 2, col: c - 1 },
            { row: r + 2, col: c + 1 },
            { row: r + 3, col: c }
          ]) {
            const hit = tryPattern(top, mid, bot, p3);
            if (hit) return hit;
          }

          // Swap into top slot (r, c) from left, right, or inline up
          for (const p3 of [
            { row: r, col: c - 1 },
            { row: r, col: c + 1 },
            { row: r - 1, col: c }
          ]) {
            const hit = tryPattern(mid, bot, top, p3);
            if (hit) return hit;
          }

          // Swap into middle slot (r+1, c) from left or right
          for (const p3 of [
            { row: r + 1, col: c - 1 },
            { row: r + 1, col: c + 1 }
          ]) {
            const hit = tryPattern(top, bot, mid, p3);
            if (hit) return hit;
          }
        }
      }
    }

    return null;
  }

  private detectSpecialSwapKind(pa: Piece, pb: Piece): SpecialComboKind | null {
    const sa = pa.special;
    const sb = pb.special;
    const isStriped = (s: SpecialType) => s === 'striped_h' || s === 'striped_v';

    if (sa === 'color_bomb' && sb === 'color_bomb') return 'color_bomb_color_bomb';
    if ((sa === 'color_bomb' && isStriped(sb)) || (sb === 'color_bomb' && isStriped(sa))) {
      return 'color_bomb_striped';
    }
    if ((sa === 'color_bomb' && sb === 'wrapped') || (sb === 'color_bomb' && sa === 'wrapped')) {
      return 'color_bomb_wrapped';
    }
    if (sa === 'color_bomb' || sb === 'color_bomb') return 'color_bomb_single';
    if (isStriped(sa) && isStriped(sb)) return 'striped_striped';
    if ((isStriped(sa) && sb === 'wrapped') || (isStriped(sb) && sa === 'wrapped')) {
      return 'striped_wrapped';
    }
    if (sa === 'wrapped' && sb === 'wrapped') return 'wrapped_wrapped';

    // Single special (striped/wrapped) swapped with a different element triggers immediate synthesis + blast
    if ((sa !== 'none' || sb !== 'none') && pa.element !== pb.element) {
      return 'special_element_swap';
    }

    return null;
  }

  private resolveSpecialComboStep(
    from: GridPos,
    to: GridPos,
    pieceAtFrom: Piece,
    pieceAtTo: Piece,
    comboKind: SpecialComboKind,
    comboStep: number
  ): ResolutionStep {
    const blastSet = new Set<string>([posKey(from.row, from.col), posKey(to.row, to.col)]);
    const add = (r: number, c: number) => {
      if (this.inBounds(r, c) && this.grid[r][c].playable) {
        blastSet.add(posKey(r, c));
      }
    };

    switch (comboKind) {
      case 'striped_striped': {
        for (let c = 0; c < this.cols; c++) add(to.row, c);
        for (let r = 0; r < this.rows; r++) add(r, to.col);
        break;
      }
      case 'striped_wrapped': {
        for (let dr = -1; dr <= 1; dr++) {
          for (let c = 0; c < this.cols; c++) add(to.row + dr, c);
        }
        for (let dc = -1; dc <= 1; dc++) {
          for (let r = 0; r < this.rows; r++) add(r, to.col + dc);
        }
        break;
      }
      case 'wrapped_wrapped': {
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) add(to.row + dr, to.col + dc);
        }
        break;
      }
      case 'color_bomb_striped': {
        const targetEl = this.findMostCommonElement();
        if (targetEl) {
          let toggle = 0;
          for (const cell of this.getAllPlayableCells()) {
            if (cell.piece?.element === targetEl) {
              cell.piece.special = toggle % 2 === 0 ? 'striped_h' : 'striped_v';
              toggle += 1;
              add(cell.row, cell.col);
            }
          }
        }
        break;
      }
      case 'color_bomb_wrapped': {
        const other = pieceAtFrom.special === 'color_bomb' ? pieceAtTo : pieceAtFrom;
        const targetEl = other.element ?? this.findMostCommonElement();
        if (targetEl) {
          for (const cell of this.getAllPlayableCells()) {
            if (cell.piece?.element === targetEl) {
              cell.piece.special = 'wrapped';
              add(cell.row, cell.col);
            }
          }
        }
        break;
      }
      case 'color_bomb_color_bomb': {
        for (const cell of this.getAllPlayableCells()) {
          add(cell.row, cell.col);
        }
        break;
      }
      case 'color_bomb_single': {
        const other = pieceAtFrom.special === 'color_bomb' ? pieceAtTo : pieceAtFrom;
        for (const cell of this.getAllPlayableCells()) {
          if (cell.piece?.element === other.element) add(cell.row, cell.col);
        }
        break;
      }
      case 'special_element_swap': {
        const specialPos = pieceAtTo.special !== 'none' ? to : from;
        const specialType = pieceAtTo.special !== 'none' ? pieceAtTo.special : pieceAtFrom.special;
        this.addSingleSpecialBlast(specialPos.row, specialPos.col, specialType, blastSet);
        break;
      }
    }

    this.expandChainedSpecials(blastSet);

    const clearedCells: ClearedPieceRecord[] = [];
    const damagedObstacles: DamagedObstacleRecord[] = [];
    const collectedByElement: Partial<Record<ElementType, number>> = {};
    const clearedObstaclesByType: Partial<Record<ObstacleType, number>> = {};

    const questionBoxHit = this.tryDamageQuestionBox(blastSet);

    for (const k of blastSet) {
      const [r, c] = k.split(',').map(Number);
      const cell = this.grid[r][c];
      if (cell.isQuestionBox) continue;

      if (cell.obstacle !== 'none') {
        const prev = cell.obstacle;
        const next = this.damageObstacleLayers(prev, 1);
        cell.obstacle = next;
        damagedObstacles.push({ row: r, col: c, prev, next });
        if (next === 'none') {
          const clearedKey = cell.initialObstacle === 'ice_2' ? 'ice_2' : prev;
          clearedObstaclesByType[clearedKey] = (clearedObstaclesByType[clearedKey] ?? 0) + 1;
          cell.initialObstacle = 'none';
        }
        if (prev === 'lock') {
          continue;
        }
      }

      if (cell.piece) {
        clearedCells.push({
          row: r,
          col: c,
          pieceId: cell.piece.id,
          element: cell.piece.element,
          special: cell.piece.special
        });
        collectedByElement[cell.piece.element] = (collectedByElement[cell.piece.element] ?? 0) + 1;
        cell.piece = null;
      }
    }

    const { falls, spawns } = this.applyGravityAndRefill();
    const scoreFromMatches = clearedCells.length * BASE_PIECE_SCORE * comboStep;

    return {
      comboStep,
      clearedCells,
      spawnedSpecials: [],
      damagedObstacles,
      questionBoxHit,
      matches: [],
      specialComboType: comboKind,
      primaryElement: pieceAtTo.element,
      maxMatchLength: 4,
      hasLTShape: false,
      scoreFromMatches,
      falls,
      spawns,
      collectedByElement,
      clearedObstaclesByType
    };
  }

  private resolveMatchStep(
    matches: MatchCluster[],
    comboStep: number,
    specialComboType: SpecialComboKind | null
  ): ResolutionStep {
    const clearSet = new Set<string>();
    const spawnMap = new Map<string, { row: number; col: number; element: ElementType; special: SpecialType }>();

    let primaryElement: ElementType | null = null;
    let maxMatchLength = 0;
    let hasLTShape = false;

    for (const cluster of matches) {
      if (!primaryElement || cluster.cells.length > maxMatchLength) {
        primaryElement = cluster.element;
      }
      maxMatchLength = Math.max(maxMatchLength, cluster.maxRunLength);
      if (cluster.shape === 'lt') hasLTShape = true;

      for (const p of cluster.cells) {
        clearSet.add(posKey(p.row, p.col));
      }

      if (cluster.spawnSpecial !== 'none') {
        const sk = posKey(cluster.spawnPos.row, cluster.spawnPos.col);
        const targetCell = this.grid[cluster.spawnPos.row][cluster.spawnPos.col];
        if (targetCell.obstacle !== 'lock') {
          spawnMap.set(sk, {
            row: cluster.spawnPos.row,
            col: cluster.spawnPos.col,
            element: cluster.element,
            special: cluster.spawnSpecial
          });
        }
      }
    }

    this.expandChainedSpecials(clearSet);

    const clearedCells: ClearedPieceRecord[] = [];
    const spawnedSpecials: Array<{ row: number; col: number; piece: Piece }> = [];
    const damagedObstacles: DamagedObstacleRecord[] = [];
    const collectedByElement: Partial<Record<ElementType, number>> = {};
    const clearedObstaclesByType: Partial<Record<ObstacleType, number>> = {};

    const questionBoxHit = this.tryDamageQuestionBox(clearSet);

    // Adjacent sand damage (sand clears when matched inside or orthogonally adjacent)
    const adjacentSandCleared = new Set<string>();
    for (const k of clearSet) {
      const [r, c] = k.split(',').map(Number);
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1]
      ]) {
        const nr = r + dr;
        const nc = c + dc;
        const nk = posKey(nr, nc);
        if (this.inBounds(nr, nc) && !clearSet.has(nk) && this.grid[nr][nc].obstacle === 'sand') {
          adjacentSandCleared.add(nk);
        }
      }
    }

    for (const nk of adjacentSandCleared) {
      const [r, c] = nk.split(',').map(Number);
      this.grid[r][c].obstacle = 'none';
      this.grid[r][c].initialObstacle = 'none';
      damagedObstacles.push({ row: r, col: c, prev: 'sand', next: 'none' });
      clearedObstaclesByType.sand = (clearedObstaclesByType.sand ?? 0) + 1;
    }

    for (const k of clearSet) {
      const [r, c] = k.split(',').map(Number);
      const cell = this.grid[r][c];
      if (cell.isQuestionBox) continue;

      if (cell.obstacle !== 'none') {
        const prev = cell.obstacle;
        const next = this.damageObstacleLayers(prev, 1);
        cell.obstacle = next;
        damagedObstacles.push({ row: r, col: c, prev, next });
        if (next === 'none') {
          const clearedKey = cell.initialObstacle === 'ice_2' ? 'ice_2' : prev;
          clearedObstaclesByType[clearedKey] = (clearedObstaclesByType[clearedKey] ?? 0) + 1;
          cell.initialObstacle = 'none';
        }
        if (prev === 'lock') {
          // Unlock in place without removing the piece immediately
          continue;
        }
      }

      if (cell.piece) {
        clearedCells.push({
          row: r,
          col: c,
          pieceId: cell.piece.id,
          element: cell.piece.element,
          special: cell.piece.special
        });
        collectedByElement[cell.piece.element] = (collectedByElement[cell.piece.element] ?? 0) + 1;
        cell.piece = null;
      }

      const sp = spawnMap.get(k);
      if (sp) {
        const specialPiece = this.createPiece(sp.element, sp.special);
        cell.piece = specialPiece;
        spawnedSpecials.push({ row: sp.row, col: sp.col, piece: specialPiece });
      }
    }

    const { falls, spawns } = this.applyGravityAndRefill();
    const scoreFromMatches = clearedCells.length * BASE_PIECE_SCORE * comboStep;

    return {
      comboStep,
      clearedCells,
      spawnedSpecials,
      damagedObstacles,
      questionBoxHit,
      matches,
      specialComboType,
      primaryElement,
      maxMatchLength,
      hasLTShape,
      scoreFromMatches,
      falls,
      spawns,
      collectedByElement,
      clearedObstaclesByType
    };
  }

  private expandChainedSpecials(clearSet: Set<string>): void {
    const queue = Array.from(clearSet);
    const triggered = new Set<string>();

    while (queue.length > 0) {
      const k = queue.shift()!;
      if (triggered.has(k)) continue;
      const [r, c] = k.split(',').map(Number);
      const cell = this.grid[r][c];
      if (!cell.piece || cell.piece.special === 'none') continue;

      triggered.add(k);
      const before = clearSet.size;
      this.addSingleSpecialBlast(r, c, cell.piece.special, clearSet);
      if (clearSet.size > before) {
        for (const nk of clearSet) {
          if (!triggered.has(nk)) queue.push(nk);
        }
      }
    }
  }

  private addSingleSpecialBlast(row: number, col: number, special: SpecialType, targetSet: Set<string>): void {
    const add = (r: number, c: number) => {
      if (this.inBounds(r, c) && this.grid[r][c].playable) {
        targetSet.add(posKey(r, c));
      }
    };

    if (special === 'striped_h') {
      for (let c = 0; c < this.cols; c++) add(row, c);
    } else if (special === 'striped_v') {
      for (let r = 0; r < this.rows; r++) add(r, col);
    } else if (special === 'wrapped') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) add(row + dr, col + dc);
      }
    } else if (special === 'color_bomb') {
      const targetEl = this.findMostCommonElement();
      if (targetEl) {
        for (const cell of this.getAllPlayableCells()) {
          if (cell.piece?.element === targetEl) add(cell.row, cell.col);
        }
      }
    }
  }

  private tryDamageQuestionBox(affectedKeys: Set<string>): QuestionBoxHitRecord | null {
    const qCell = this.getQuestionBoxCell();
    if (!qCell || qCell.questionBoxHits >= qCell.questionBoxRequired) return null;

    const { row, col } = qCell;
    const touched =
      affectedKeys.has(posKey(row, col)) ||
      affectedKeys.has(posKey(row - 1, col)) ||
      affectedKeys.has(posKey(row + 1, col)) ||
      affectedKeys.has(posKey(row, col - 1)) ||
      affectedKeys.has(posKey(row, col + 1));

    if (!touched) return null;

    qCell.questionBoxHits += 1;
    const broken = qCell.questionBoxHits >= qCell.questionBoxRequired;
    if (broken) {
      qCell.isQuestionBox = false;
    }

    return {
      hitNumber: qCell.questionBoxHits,
      required: qCell.questionBoxRequired,
      broken,
      pos: { row, col }
    };
  }

  private damageObstacleLayers(obstacle: ObstacleType, layers: number): ObstacleType {
    let cur = obstacle;
    for (let i = 0; i < layers; i++) {
      if (cur === 'ice_2') cur = 'ice_1';
      else if (cur === 'ice_1' || cur === 'lock' || cur === 'sand') cur = 'none';
    }
    return cur;
  }

  private applyGravityAndRefill(): { falls: FallRecord[]; spawns: SpawnRecord[] } {
    const falls: FallRecord[] = [];
    const spawns: SpawnRecord[] = [];

    for (let c = 0; c < this.cols; c++) {
      // Drop movable pieces downwards, skipping fixed questionBox and locked cells
      for (let r = this.rows - 1; r >= 0; r--) {
        const target = this.grid[r][c];
        if (!target.playable || target.isQuestionBox || target.obstacle === 'lock' || target.piece !== null) {
          continue;
        }

        // Find nearest movable piece above
        for (let srcR = r - 1; srcR >= 0; srcR--) {
          const src = this.grid[srcR][c];
          if (!src.playable || src.isQuestionBox || src.obstacle === 'lock') continue;
          if (src.piece !== null) {
            target.piece = src.piece;
            src.piece = null;
            falls.push({
              pieceId: target.piece.id,
              element: target.piece.element,
              special: target.piece.special,
              fromRow: srcR,
              toRow: r,
              col: c
            });
            break;
          }
        }
      }

      // Refill empty slots from top
      let spawnCountInCol = 0;
      for (let r = this.rows - 1; r >= 0; r--) {
        const cell = this.grid[r][c];
        if (!cell.playable || cell.isQuestionBox || cell.obstacle === 'lock' || cell.piece !== null) {
          continue;
        }
        spawnCountInCol += 1;
        const neighborEl =
          r + 1 < this.rows && this.grid[r + 1][c].piece ? this.grid[r + 1][c].piece!.element : null;
        const newPiece = this.createPiece(
          this.spawner.spawnElement({ neighborElement: neighborEl }),
          'none'
        );
        cell.piece = newPiece;
        spawns.push({
          pieceId: newPiece.id,
          element: newPiece.element,
          special: newPiece.special,
          row: r,
          col: c,
          spawnOffsetRows: spawnCountInCol
        });
      }
    }

    return { falls, spawns };
  }

  private findMostCommonElement(): ElementType | null {
    const counts = new Map<ElementType, number>();
    for (const cell of this.getAllPlayableCells()) {
      if (cell.piece && cell.piece.special !== 'color_bomb') {
        counts.set(cell.piece.element, (counts.get(cell.piece.element) ?? 0) + 1);
      }
    }
    let best: ElementType | null = null;
    let bestCount = 0;
    for (const [el, count] of counts) {
      if (count > bestCount) {
        bestCount = count;
        best = el;
      }
    }
    return best;
  }

  private getAllPlayableCells(): Cell[] {
    const out: Cell[] = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.grid[r][c].playable) out.push(this.grid[r][c]);
      }
    }
    return out;
  }
}
