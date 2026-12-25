import Phaser from 'phaser';
import type { LocalizedText } from '../types/gameTypes';
import { BaseMiniGameScene } from './BaseMiniGameScene';
import { MirrorGrid, type MirrorArenaRect, type MirrorGridPos } from './math/mirrorGrid';

interface MirrorTrapParams {
  arena: MirrorArenaRect;
  shardSpeed: number;
  wallGrowSpeed: number;
  candles: number;
  targetAreaPercent: number;
}

type SealAxis = 'horizontal' | 'vertical';

interface GrowingBeam {
  axis: SealAxis;
  originRow: number;
  originCol: number;
  originX: number;
  originY: number;
  negDist: number;
  posDist: number;
  negDone: boolean;
  posDone: boolean;
  cells: MirrorGridPos[];
}

export class MirrorTrapScene extends BaseMiniGameScene {
  private params!: MirrorTrapParams;
  private grid!: MirrorGrid;
  private axis: SealAxis = 'horizontal';
  private candlesLeft = 3;

  private shardX = 180;
  private shardY = 335;
  private shardVx = 175;
  private shardVy = 172;
  private readonly shardRadius = 8;

  private activeBeam: GrowingBeam | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private gfx?: Phaser.GameObjects.Graphics;
  private axisBtn: HTMLButtonElement | null = null;
  private spaceKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor() {
    super({ key: 'MirrorTrapScene' });
  }

  protected getDefaultLevelId(): string {
    return 'w4_mg1';
  }

  protected getTitleLocalized(): LocalizedText {
    return { ar: 'غرفة المرايا — حصر الشظية', en: 'Chamber of Mirrors — Trap the Shard' };
  }

  protected getBackdropHex(): string {
    return '#09090B';
  }

  protected onMiniGameCreate(): void {
    const raw = (this.levelConfig.params ?? {}) as Partial<MirrorTrapParams>;
    this.params = {
      arena: raw.arena ?? { x: 24, y: 140, width: 312, height: 390 },
      shardSpeed: raw.shardSpeed ?? 245,
      wallGrowSpeed: raw.wallGrowSpeed ?? 440,
      candles: raw.candles ?? 3,
      targetAreaPercent: raw.targetAreaPercent ?? 25
    };

    this.grid = new MirrorGrid(this.params.arena, 26, 32, this.params.targetAreaPercent);
    this.axis = 'horizontal';
    this.candlesLeft = this.params.candles;
    this.activeBeam = null;
    this.dragStart = null;

    // Position shard in center of mirror with deterministic diagonal velocity of exact magnitude shardSpeed
    this.shardX = this.params.arena.x + this.params.arena.width * 0.5;
    this.shardY = this.params.arena.y + this.params.arena.height * 0.5;
    const angle = 0.72;
    this.shardVx = Math.cos(angle) * this.params.shardSpeed;
    this.shardVy = Math.sin(angle) * this.params.shardSpeed;

    this.add
      .image(180, 335, 'magic_circle')
      .setScale(0.95)
      .setAlpha(0.16)
      .setTint(0xbe123c)
      .setDepth(1);

    this.gfx = this.add.graphics().setDepth(10);
    this.mountAxisToggle();
    this.updateMirrorStatus();
    this.renderMirror();

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointerup', this.onPointerUp, this);

    this.spaceKeyHandler = (event: KeyboardEvent) => {
      if (this.phase !== 'PLAYING') return;
      if (event.key === ' ') {
        event.preventDefault();
        this.toggleAxis();
      }
    };
    this.input.keyboard?.on('keydown', this.spaceKeyHandler);
  }

  protected onMiniGameStart(): void {
    this.updateMirrorStatus();
  }

  protected onLanguageChanged(): void {
    this.refreshAxisButtonLabel();
    this.updateMirrorStatus();
  }

  public update(_time: number, delta: number): void {
    if (this.disposed) return;
    const dt = Math.min(delta / 1000, 0.05);

    if (this.phase === 'PLAYING') {
      this.stepShard(dt);
      this.stepActiveBeam(dt);
    }

    this.renderMirror();
  }

  protected onMiniGameCleanup(): void {
    this.input.off('pointerdown', this.onPointerDown, this);
    this.input.off('pointerup', this.onPointerUp, this);
    if (this.spaceKeyHandler) {
      this.input.keyboard?.off('keydown', this.spaceKeyHandler);
      this.spaceKeyHandler = null;
    }
    this.axisBtn = null;
    this.activeBeam = null;
  }

  private stepShard(dt: number): void {
    // 4 substeps ensure zero tunneling at 245 px/s across 12px cells
    const substeps = 4;
    const subDt = dt / substeps;

    for (let s = 0; s < substeps; s++) {
      const nextX = this.shardX + this.shardVx * subDt;
      const gx = this.grid.worldToGrid(
        nextX + Math.sign(this.shardVx) * this.shardRadius,
        this.shardY
      );
      if (this.grid.isSolid(gx.row, gx.col)) {
        this.shardVx = -this.shardVx;
      } else {
        this.shardX = nextX;
      }

      const nextY = this.shardY + this.shardVy * subDt;
      const gy = this.grid.worldToGrid(
        this.shardX,
        nextY + Math.sign(this.shardVy) * this.shardRadius
      );
      if (this.grid.isSolid(gy.row, gy.col)) {
        this.shardVy = -this.shardVy;
      } else {
        this.shardY = nextY;
      }

      // Normalize velocity to exact shardSpeed so elastic energy never decays
      const speed = Math.hypot(this.shardVx, this.shardVy);
      if (speed > 1e-4) {
        this.shardVx = (this.shardVx / speed) * this.params.shardSpeed;
        this.shardVy = (this.shardVy / speed) * this.params.shardSpeed;
      }
    }
  }

  private stepActiveBeam(dt: number): void {
    const beam = this.activeBeam;
    if (!beam) return;

    const grow = this.params.wallGrowSpeed * dt;
    const cellSet = new Set<string>(beam.cells.map((c) => `${c.row},${c.col}`));

    const addCell = (r: number, c: number) => {
      const k = `${r},${c}`;
      if (!cellSet.has(k) && this.grid.isFree(r, c)) {
        cellSet.add(k);
        beam.cells.push({ row: r, col: c });
      }
    };

    if (beam.axis === 'horizontal') {
      if (!beam.negDone) {
        beam.negDist += grow;
        const tipX = beam.originX - beam.negDist;
        const tipGrid = this.grid.worldToGrid(tipX, beam.originY);
        for (let c = beam.originCol; c >= tipGrid.col; c--) {
          if (this.grid.isSolid(beam.originRow, c)) {
            beam.negDone = true;
            break;
          }
          addCell(beam.originRow, c);
        }
      }
      if (!beam.posDone) {
        beam.posDist += grow;
        const tipX = beam.originX + beam.posDist;
        const tipGrid = this.grid.worldToGrid(tipX, beam.originY);
        for (let c = beam.originCol; c <= tipGrid.col; c++) {
          if (this.grid.isSolid(beam.originRow, c)) {
            beam.posDone = true;
            break;
          }
          addCell(beam.originRow, c);
        }
      }

      // Check shard collision against growing horizontal beam
      const minX = beam.originX - beam.negDist;
      const maxX = beam.originX + beam.posDist;
      if (
        this.shardX >= minX - this.shardRadius &&
        this.shardX <= maxX + this.shardRadius &&
        Math.abs(this.shardY - beam.originY) <= this.shardRadius + 5
      ) {
        this.shatterBeamAndBurnCandle();
        return;
      }
    } else {
      if (!beam.negDone) {
        beam.negDist += grow;
        const tipY = beam.originY - beam.negDist;
        const tipGrid = this.grid.worldToGrid(beam.originX, tipY);
        for (let r = beam.originRow; r >= tipGrid.row; r--) {
          if (this.grid.isSolid(r, beam.originCol)) {
            beam.negDone = true;
            break;
          }
          addCell(r, beam.originCol);
        }
      }
      if (!beam.posDone) {
        beam.posDist += grow;
        const tipY = beam.originY + beam.posDist;
        const tipGrid = this.grid.worldToGrid(beam.originX, tipY);
        for (let r = beam.originRow; r <= tipGrid.row; r++) {
          if (this.grid.isSolid(r, beam.originCol)) {
            beam.posDone = true;
            break;
          }
          addCell(r, beam.originCol);
        }
      }

      // Check shard collision against growing vertical beam
      const minY = beam.originY - beam.negDist;
      const maxY = beam.originY + beam.posDist;
      if (
        this.shardY >= minY - this.shardRadius &&
        this.shardY <= maxY + this.shardRadius &&
        Math.abs(this.shardX - beam.originX) <= this.shardRadius + 5
      ) {
        this.shatterBeamAndBurnCandle();
        return;
      }
    }

    if (beam.negDone && beam.posDone) {
      const shardGrid = this.grid.worldToGrid(this.shardX, this.shardY);
      const flood = this.grid.commitLineAndFloodFill(beam.cells, shardGrid);
      this.activeBeam = null;

      this.services.audio.playMatchPop(flood.newlyCapturedCells.length > 0 ? 4 : 1);
      this.updateMirrorStatus();

      if (flood.isWin) {
        this.triggerWin();
      }
    }
  }

  private shatterBeamAndBurnCandle(): void {
    this.activeBeam = null;
    this.candlesLeft = Math.max(0, this.candlesLeft - 1);
    this.services.audio.playBloodCrack();
    if (!this.services.saveData.settings.reducedMotion) {
      this.cameras.main.shake(180, 0.009);
    }
    this.updateMirrorStatus();

    if (this.candlesLeft <= 0) {
      this.triggerLoss();
    }
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING' || this.activeBeam) return;
    if (!this.isInsideArena(pointer.x, pointer.y)) return;
    this.services.audio.unlock();
    this.dragStart = { x: pointer.x, y: pointer.y };
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING' || !this.dragStart || this.activeBeam) return;
    const origin = this.dragStart;
    this.dragStart = null;

    const dx = pointer.x - origin.x;
    const dy = pointer.y - origin.y;
    let castAxis: SealAxis = this.axis;
    if (Math.hypot(dx, dy) >= 14) {
      castAxis = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
      this.axis = castAxis;
      this.refreshAxisButtonLabel();
    }

    this.launchBeamAt(origin.x, origin.y, castAxis);
  }

  private isInsideArena(x: number, y: number): boolean {
    const a = this.params.arena;
    return x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height;
  }

  private launchBeamAt(x: number, y: number, axis: SealAxis): void {
    const cell = this.grid.worldToGrid(x, y);
    if (!this.grid.isFree(cell.row, cell.col)) return;
    const center = this.grid.gridToWorldCenter(cell.row, cell.col);

    this.services.audio.playUiClick();
    this.activeBeam = {
      axis,
      originRow: cell.row,
      originCol: cell.col,
      originX: center.x,
      originY: center.y,
      negDist: 0,
      posDist: 0,
      negDone: false,
      posDone: false,
      cells: [{ row: cell.row, col: cell.col }]
    };
  }

  private toggleAxis(): void {
    this.services.audio.playUiClick();
    this.axis = this.axis === 'horizontal' ? 'vertical' : 'horizontal';
    this.refreshAxisButtonLabel();
  }

  private renderMirror(): void {
    if (!this.gfx) return;
    const g = this.gfx;
    g.clear();

    const a = this.params.arena;
    const cw = this.grid.cellWidth;
    const ch = this.grid.cellHeight;

    // Dark obsidian mirror chamber base
    g.fillStyle(0x141418, 1);
    g.fillRect(a.x, a.y, a.width, a.height);

    // Draw grid cells (1 = sealed runic wall, 2 = captured purified golden mirror)
    for (let r = 0; r < this.grid.rows; r++) {
      for (let c = 0; c < this.grid.cols; c++) {
        const state = this.grid.cells[r][c];
        if (state === 0) continue;
        const px = a.x + c * cw;
        const py = a.y + r * ch;
        if (state === 1) {
          g.fillStyle(0x78350f, 0.95);
          g.fillRect(px, py, Math.ceil(cw), Math.ceil(ch));
          g.fillStyle(0xf59e0b, 0.55);
          g.fillRect(px + 2, py + 2, Math.max(2, cw - 4), Math.max(2, ch - 4));
        } else if (state === 2) {
          g.fillStyle(0xb45309, 0.34);
          g.fillRect(px, py, Math.ceil(cw), Math.ceil(ch));
        }
      }
    }

    // Ornate mirror border frame
    g.lineStyle(3, 0xe4e4e7, 0.85);
    g.strokeRect(a.x, a.y, a.width, a.height);

    // Growing runic seal beam
    if (this.activeBeam) {
      const b = this.activeBeam;
      g.lineStyle(6, 0x38bdf8, 0.95);
      g.beginPath();
      if (b.axis === 'horizontal') {
        g.moveTo(Math.max(a.x, b.originX - b.negDist), b.originY);
        g.lineTo(Math.min(a.x + a.width, b.originX + b.posDist), b.originY);
      } else {
        g.moveTo(b.originX, Math.max(a.y, b.originY - b.negDist));
        g.lineTo(b.originX, Math.min(a.y + a.height, b.originY + b.posDist));
      }
      g.strokePath();
    }

    // Curse Shard (distinct diamond-star crimson crystal)
    const sx = this.shardX;
    const sy = this.shardY;
    const pts = [
      new Phaser.Geom.Point(sx, sy - 10),
      new Phaser.Geom.Point(sx + 8, sy),
      new Phaser.Geom.Point(sx, sy + 10),
      new Phaser.Geom.Point(sx - 8, sy)
    ];
    g.fillStyle(0xf43f5e, 0.35);
    g.fillCircle(sx, sy, 13);
    g.fillStyle(0xbe123c, 1);
    g.fillPoints(pts, true);
    g.lineStyle(2, 0xfff1f2, 1);
    g.strokePoints(pts, true);
  }

  private updateMirrorStatus(): void {
    const pct = this.grid.getFreeAreaPercent().toFixed(0);
    const candles = '🕯'.repeat(this.candlesLeft) || '✕';
    this.setStatusPill({
      ar: `المساحة: ${pct}% (هدف ≤${this.params.targetAreaPercent}%) • ${candles}`,
      en: `Area: ${pct}% (Goal ≤${this.params.targetAreaPercent}%) • ${candles}`
    });
  }

  private mountAxisToggle(): void {
    const slot = this.getBottomSlot();
    if (!slot) return;
    slot.replaceChildren();

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-mirror-axis';
    btn.className = 'kol-action-btn is-active kol-interactive';
    btn.style.minHeight = '48px';
    btn.style.width = '100%';
    btn.addEventListener('click', () => this.toggleAxis());
    this.axisBtn = btn;
    this.refreshAxisButtonLabel();
    slot.append(btn);
  }

  private refreshAxisButtonLabel(): void {
    if (!this.axisBtn) return;
    this.axisBtn.textContent =
      this.axis === 'horizontal'
        ? this.services.i18n.t({
            ar: 'اتجاه خط الختم: أفقي ═  (انقر للتبديل أو Space)',
            en: 'Seal Axis: Horizontal ═  (Tap or Space to toggle)'
          })
        : this.services.i18n.t({
            ar: 'اتجاه خط الختم: عمودي ║  (انقر للتبديل أو Space)',
            en: 'Seal Axis: Vertical ║  (Tap or Space to toggle)'
          });
  }
}
