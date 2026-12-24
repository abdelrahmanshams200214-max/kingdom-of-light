export type MirrorCellState = 0 | 1 | 2; // 0 = free, 1 = sealed wall, 2 = captured purified mirror

export interface MirrorArenaRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MirrorGridPos {
  row: number;
  col: number;
}

export interface MirrorFloodResult {
  newlyCapturedCells: MirrorGridPos[];
  freeCellsRemaining: number;
  freeAreaPercent: number;
  isWin: boolean;
}

export class MirrorGrid {
  public readonly cols: number;
  public readonly rows: number;
  public readonly arena: MirrorArenaRect;
  public readonly cellWidth: number;
  public readonly cellHeight: number;
  public readonly targetAreaPercent: number;
  public readonly initialInteriorCells: number;
  public readonly cells: MirrorCellState[][];

  private freeCount: number;

  constructor(
    arena: MirrorArenaRect = { x: 24, y: 140, width: 312, height: 390 },
    cols = 26,
    rows = 32,
    targetAreaPercent = 25
  ) {
    this.arena = arena;
    this.cols = cols;
    this.rows = rows;
    this.cellWidth = arena.width / cols;
    this.cellHeight = arena.height / rows;
    this.targetAreaPercent = targetAreaPercent;
    this.initialInteriorCells = Math.max(1, (cols - 2) * (rows - 2));
    this.freeCount = this.initialInteriorCells;

    this.cells = [];
    for (let r = 0; r < rows; r++) {
      const rowArr: MirrorCellState[] = [];
      for (let c = 0; c < cols; c++) {
        const isBorder = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
        rowArr.push(isBorder ? 1 : 0);
      }
      this.cells.push(rowArr);
    }
  }

  public inBounds(row: number, col: number): boolean {
    return row >= 0 && row < this.rows && col >= 0 && col < this.cols;
  }

  public isFree(row: number, col: number): boolean {
    return this.inBounds(row, col) && this.cells[row][col] === 0;
  }

  public isSolid(row: number, col: number): boolean {
    return !this.inBounds(row, col) || this.cells[row][col] !== 0;
  }

  public worldToGrid(x: number, y: number): MirrorGridPos {
    const col = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.arena.x) / this.cellWidth)));
    const row = Math.max(0, Math.min(this.rows - 1, Math.floor((y - this.arena.y) / this.cellHeight)));
    return { row, col };
  }

  public gridToWorldCenter(row: number, col: number): { x: number; y: number } {
    return {
      x: this.arena.x + (col + 0.5) * this.cellWidth,
      y: this.arena.y + (row + 0.5) * this.cellHeight
    };
  }

  public getFreeAreaPercent(): number {
    return Math.round((this.freeCount / this.initialInteriorCells) * 1000) / 10;
  }

  public getFreeCellsRemaining(): number {
    return this.freeCount;
  }

  public commitLineAndFloodFill(
    lineCells: readonly MirrorGridPos[],
    shardPos: MirrorGridPos
  ): MirrorFloodResult {
    // 1. Seal wall cells
    for (const p of lineCells) {
      if (this.inBounds(p.row, p.col) && this.cells[p.row][p.col] === 0) {
        this.cells[p.row][p.col] = 1;
      }
    }

    // 2. Find valid free seed near shard position
    const seed = this.findNearestFreeCell(shardPos);
    const visited = new Uint8Array(this.rows * this.cols);
    const queue: MirrorGridPos[] = [];

    if (seed) {
      visited[seed.row * this.cols + seed.col] = 1;
      queue.push(seed);
    }

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const neighbors: MirrorGridPos[] = [
        { row: cur.row - 1, col: cur.col },
        { row: cur.row + 1, col: cur.col },
        { row: cur.row, col: cur.col - 1 },
        { row: cur.row, col: cur.col + 1 }
      ];
      for (const n of neighbors) {
        if (!this.inBounds(n.row, n.col)) continue;
        const idx = n.row * this.cols + n.col;
        if (visited[idx] === 1 || this.cells[n.row][n.col] !== 0) continue;
        visited[idx] = 1;
        queue.push(n);
      }
    }

    // 3. Convert every unreachable free cell into purified golden glass (2)
    const newlyCapturedCells: MirrorGridPos[] = [];
    let reachableFree = 0;

    for (let r = 1; r < this.rows - 1; r++) {
      for (let c = 1; c < this.cols - 1; c++) {
        if (this.cells[r][c] === 0) {
          if (visited[r * this.cols + c] === 1) {
            reachableFree += 1;
          } else {
            this.cells[r][c] = 2;
            newlyCapturedCells.push({ row: r, col: c });
          }
        }
      }
    }

    this.freeCount = reachableFree;
    const freeAreaPercent = this.getFreeAreaPercent();

    return {
      newlyCapturedCells,
      freeCellsRemaining: reachableFree,
      freeAreaPercent,
      isWin: freeAreaPercent <= this.targetAreaPercent
    };
  }

  private findNearestFreeCell(origin: MirrorGridPos): MirrorGridPos | null {
    if (this.isFree(origin.row, origin.col)) return origin;

    let best: MirrorGridPos | null = null;
    let bestDist = Infinity;
    for (let r = 1; r < this.rows - 1; r++) {
      for (let c = 1; c < this.cols - 1; c++) {
        if (this.cells[r][c] === 0) {
          const d = Math.abs(r - origin.row) + Math.abs(c - origin.col);
          if (d < bestDist) {
            bestDist = d;
            best = { row: r, col: c };
          }
        }
      }
    }
    return best;
  }
}
