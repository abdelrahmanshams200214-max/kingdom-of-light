export interface DigCell {
  row: number;
  col: number;
  key: string;
  x: number;
  y: number;
  filled: boolean;
}

export interface DigGridConfig {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  cellSize?: number;
  preClearedZones?: Array<{ x: number; y: number; radius: number }>;
}

export class DigGrid {
  public readonly minX: number;
  public readonly maxX: number;
  public readonly minY: number;
  public readonly maxY: number;
  public readonly cellSize: number;
  public readonly cols: number;
  public readonly rows: number;
  private readonly cells: DigCell[][];
  private filledCount = 0;

  constructor(config: DigGridConfig = {}) {
    this.minX = config.minX ?? 36;
    this.maxX = config.maxX ?? 324;
    this.minY = config.minY ?? 160;
    this.maxY = config.maxY ?? 500;
    this.cellSize = config.cellSize ?? 18;
    this.cols = Math.max(1, Math.floor((this.maxX - this.minX) / this.cellSize));
    this.rows = Math.max(1, Math.floor((this.maxY - this.minY) / this.cellSize));

    const preCleared = config.preClearedZones ?? [];
    this.cells = [];

    for (let r = 0; r < this.rows; r++) {
      const rowArr: DigCell[] = [];
      for (let c = 0; c < this.cols; c++) {
        const x = this.minX + c * this.cellSize + this.cellSize / 2;
        const y = this.minY + r * this.cellSize + this.cellSize / 2;
        const hitsClearZone = preCleared.some(
          (z) => Math.hypot(x - z.x, y - z.y) <= z.radius + this.cellSize * 0.35
        );
        const filled = !hitsClearZone;
        if (filled) this.filledCount += 1;

        rowArr.push({
          row: r,
          col: c,
          key: `${r},${c}`,
          x,
          y,
          filled
        });
      }
      this.cells.push(rowArr);
    }
  }

  public carveCircle(worldX: number, worldY: number, brushRadius: number): DigCell[] {
    if (brushRadius <= 0) return [];

    const minCol = Math.max(
      0,
      Math.floor((worldX - brushRadius - this.minX) / this.cellSize)
    );
    const maxCol = Math.min(
      this.cols - 1,
      Math.floor((worldX + brushRadius - this.minX) / this.cellSize)
    );
    const minRow = Math.max(
      0,
      Math.floor((worldY - brushRadius - this.minY) / this.cellSize)
    );
    const maxRow = Math.min(
      this.rows - 1,
      Math.floor((worldY + brushRadius - this.minY) / this.cellSize)
    );

    if (minCol > maxCol || minRow > maxRow) return [];

    const carved: DigCell[] = [];
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = this.cells[r][c];
        if (!cell.filled) continue;
        const dist = Math.hypot(cell.x - worldX, cell.y - worldY);
        if (dist <= brushRadius) {
          cell.filled = false;
          this.filledCount -= 1;
          carved.push(cell);
        }
      }
    }

    return carved;
  }

  public isFilled(row: number, col: number): boolean {
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return false;
    return this.cells[row][col].filled;
  }

  public getCell(row: number, col: number): DigCell | null {
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return null;
    return this.cells[row][col];
  }

  public getFilledCells(): DigCell[] {
    const out: DigCell[] = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.cells[r][c].filled) out.push(this.cells[r][c]);
      }
    }
    return out;
  }

  public getFilledCount(): number {
    return this.filledCount;
  }

  public getTotalCells(): number {
    return this.rows * this.cols;
  }
}
