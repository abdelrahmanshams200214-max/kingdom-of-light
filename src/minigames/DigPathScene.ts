import Phaser from 'phaser';
import type { LocalizedText } from '../types/gameTypes';
import { BaseMiniGameScene } from './BaseMiniGameScene';
import { DigGrid } from './math/digGrid';
import { CAT_HAZARD, CAT_SENSOR, CAT_TARGET, CAT_TERRAIN } from './physicsCategories';

interface EmberHazard {
  x: number;
  y: number;
  radius: number;
}

interface DigPathParams {
  cellSize: number;
  brushRadius: number;
  emberHazards: EmberHazard[];
  lightDropStart: { x: number; y: number };
  sealGoal: { x: number; y: number; radius: number };
}

const ASH_MIN_X = 36;
const ASH_MAX_X = 324;
const ASH_MIN_Y = 160;
const ASH_MAX_Y = 500;
const BRUSH_TEX_KEY = 'dig_brush_soft_circle';

export class DigPathScene extends BaseMiniGameScene {
  private params!: DigPathParams;
  private digGrid!: DigGrid;
  private cellBodies = new Map<string, MatterJS.BodyType>();
  private ashRt: Phaser.GameObjects.RenderTexture | null = null;
  private worldGfx?: Phaser.GameObjects.Graphics;
  private dropBody: MatterJS.BodyType | null = null;
  private dropTrail: Array<{ x: number; y: number }> = [];

  private hasCarved = false;
  private stuckSeconds = 0;
  private pulseSec = 0;
  private collisionHandler: ((e: Phaser.Physics.Matter.Events.CollisionStartEvent) => void) | null =
    null;

  constructor() {
    super({
      key: 'DigPathScene',
      physics: {
        default: 'matter',
        matter: {
          gravity: { x: 0, y: 0.85 },
          enableSleeping: false
        }
      }
    });
  }

  protected getDefaultLevelId(): string {
    return 'w2_mg1';
  }

  protected getTitleLocalized(): LocalizedText {
    return { ar: 'رماد الأرشيف — رسالة الملكة', en: 'Archive Ash — The Queen’s Letter' };
  }

  protected getBackdropHex(): string {
    return '#1C1917';
  }

  protected onMiniGameCreate(): void {
    const raw = (this.levelConfig.params ?? {}) as Partial<DigPathParams>;
    this.params = {
      cellSize: raw.cellSize ?? 18,
      brushRadius: raw.brushRadius ?? 26,
      emberHazards: raw.emberHazards ?? [
        { x: 135, y: 270, radius: 16 },
        { x: 225, y: 350, radius: 16 },
        { x: 165, y: 430, radius: 16 }
      ],
      lightDropStart: raw.lightDropStart ?? { x: 180, y: 110 },
      sealGoal: raw.sealGoal ?? { x: 180, y: 540, radius: 28 }
    };

    this.cellBodies.clear();
    this.dropTrail = [];
    this.hasCarved = false;
    this.stuckSeconds = 0;
    this.pulseSec = 0;

    this.ensureBrushTexture();

    this.digGrid = new DigGrid({
      minX: ASH_MIN_X,
      maxX: ASH_MAX_X,
      minY: ASH_MIN_Y,
      maxY: ASH_MAX_Y,
      cellSize: this.params.cellSize,
      preClearedZones: this.params.emberHazards
    });

    this.createAshRenderTexture();
    this.createMatterBodies();
    this.worldGfx = this.add.graphics().setDepth(14);
    this.renderOverlayEntities();
    this.updateStatus();
    this.mountBottomHint();

    this.input.on('pointerdown', this.onCarvePointer, this);
    this.input.on('pointermove', this.onCarveMove, this);

    this.collisionHandler = (event) => {
      if (this.phase !== 'PLAYING') return;
      for (const pair of event.pairs) {
        const a = pair.bodyA.collisionFilter.category ?? 0;
        const b = pair.bodyB.collisionFilter.category ?? 0;
        if ((a === CAT_TARGET && b === CAT_SENSOR) || (b === CAT_TARGET && a === CAT_SENSOR)) {
          this.services.audio.playFreezeChime();
          this.triggerWin();
          return;
        }
        if ((a === CAT_TARGET && b === CAT_HAZARD) || (b === CAT_TARGET && a === CAT_HAZARD)) {
          this.triggerLoss();
          return;
        }
      }
    };
    this.matter.world.on('collisionstart', this.collisionHandler);
  }

  protected onMiniGameStart(): void {
    this.setPhysicsPaused(false);
  }

  protected onLanguageChanged(): void {
    this.mountBottomHint();
    this.updateStatus();
  }

  public update(_time: number, delta: number): void {
    if (this.disposed) return;
    const dt = Math.min(delta / 1000, 0.05);
    this.pulseSec += dt;

    if (this.phase === 'PLAYING' && this.dropBody) {
      const pos = this.dropBody.position;
      this.dropTrail.push({ x: pos.x, y: pos.y });
      if (this.dropTrail.length > 10) this.dropTrail.shift();

      // Backup distance check for sealGoal
      const goal = this.params.sealGoal;
      if (Math.hypot(pos.x - goal.x, pos.y - goal.y) <= goal.radius + 9) {
        this.services.audio.playFreezeChime();
        this.triggerWin();
        return;
      }

      // Stuck detection (> 4s nearly stationary after player began carving)
      const speed = Math.hypot(this.dropBody.velocity.x, this.dropBody.velocity.y);
      if (this.hasCarved && speed < 0.2 && pos.y > ASH_MIN_Y + 6) {
        this.stuckSeconds += dt;
        if (this.stuckSeconds >= 4.0) {
          this.mountBottomHint(true);
        }
      } else {
        this.stuckSeconds = 0;
      }
    }

    this.renderOverlayEntities();
  }

  protected onMiniGameCleanup(): void {
    this.input.off('pointerdown', this.onCarvePointer, this);
    this.input.off('pointermove', this.onCarveMove, this);
    if (this.collisionHandler && this.matter?.world) {
      this.matter.world.off('collisionstart', this.collisionHandler);
    }
    this.collisionHandler = null;
    if (this.ashRt) {
      this.ashRt.destroy();
      this.ashRt = null;
    }
    this.cellBodies.clear();
    this.dropBody = null;
    this.dropTrail = [];
  }

  private ensureBrushTexture(): void {
    const r = this.params.brushRadius;
    const key = `${BRUSH_TEX_KEY}_${r}`;
    if (this.textures.exists(key)) return;
    const g = this.add.graphics();
    g.setVisible(false);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(r, r, r);
    g.generateTexture(key, r * 2, r * 2);
    g.destroy();
  }

  private createAshRenderTexture(): void {
    const width = ASH_MAX_X - ASH_MIN_X;
    const height = ASH_MAX_Y - ASH_MIN_Y;

    // Dark recessed parchment vault background behind the diggable ash
    const bg = this.add.graphics().setDepth(2);
    bg.fillStyle(0x14110f, 1);
    bg.fillRect(ASH_MIN_X, ASH_MIN_Y, width, height);
    bg.lineStyle(2, 0x78716c, 0.7);
    bg.strokeRect(ASH_MIN_X, ASH_MIN_Y, width, height);

    const rt = this.add.renderTexture(ASH_MIN_X, ASH_MIN_Y, width, height).setOrigin(0, 0).setDepth(6);
    rt.fill(0x2b2623, 1);

    // Paint subtle ash & charred parchment flecks onto RenderTexture
    const texG = this.add.graphics();
    texG.setVisible(false);
    for (let y = 6; y < height - 6; y += 14) {
      for (let x = 6; x < width - 6; x += 16) {
        texG.fillStyle((x + y) % 3 === 0 ? 0x3f3631 : 0x201c1a, 0.85);
        texG.fillRect(x, y, 4, 3);
        if ((x * 7 + y * 3) % 11 === 0) {
          texG.fillStyle(0x78350f, 0.55);
          texG.fillRect(x + 4, y + 4, 2, 2);
        }
      }
    }
    rt.draw(texG, 0, 0);
    texG.destroy();

    // Pre-erase circular pits around ember hazards so hazards are visually clear
    const brushKey = `${BRUSH_TEX_KEY}_${this.params.brushRadius}`;
    for (const h of this.params.emberHazards) {
      rt.erase(brushKey, h.x - ASH_MIN_X, h.y - ASH_MIN_Y);
    }

    this.ashRt = rt;
  }

  private createMatterBodies(): void {
    // Outer archive retaining walls
    const wallOpts = {
      isStatic: true,
      friction: 0.05,
      restitution: 0.2,
      collisionFilter: { group: 0, category: CAT_TERRAIN, mask: CAT_TARGET }
    };
    this.matter.add.rectangle(ASH_MIN_X - 8, 340, 16, 480, wallOpts);
    this.matter.add.rectangle(ASH_MAX_X + 8, 340, 16, 480, wallOpts);
    this.matter.add.rectangle(180, 584, 320, 16, wallOpts);

    // Grid static bodies for each filled ash cell
    const cs = this.params.cellSize;
    for (const cell of this.digGrid.getFilledCells()) {
      const body = this.matter.bodies.rectangle(cell.x, cell.y, cs, cs, {
        isStatic: true,
        friction: 0.04,
        restitution: 0.15,
        collisionFilter: { group: 0, category: CAT_TERRAIN, mask: CAT_TARGET }
      });
      this.matter.world.add(body);
      this.cellBodies.set(cell.key, body);
    }

    // Ember hazards (static CAT_HAZARD)
    for (const h of this.params.emberHazards) {
      const ember = this.matter.bodies.circle(h.x, h.y, h.radius, {
        isStatic: true,
        collisionFilter: { group: 0, category: CAT_HAZARD, mask: CAT_TARGET }
      });
      this.matter.world.add(ember);
    }

    // Sealed Queen's Letter goal sensor (CAT_SENSOR)
    const goal = this.params.sealGoal;
    const sensor = this.matter.bodies.circle(goal.x, goal.y, goal.radius, {
      isStatic: true,
      isSensor: true,
      collisionFilter: { group: 0, category: CAT_SENSOR, mask: CAT_TARGET }
    });
    this.matter.world.add(sensor);

    // Golden Light Drop (CAT_TARGET)
    const start = this.params.lightDropStart;
    const drop = this.matter.bodies.circle(start.x, start.y, 11, {
      friction: 0.03,
      frictionAir: 0.004,
      restitution: 0.2,
      density: 0.0035,
      collisionFilter: {
        group: 0,
        category: CAT_TARGET,
        mask: CAT_TERRAIN | CAT_HAZARD | CAT_SENSOR
      }
    });
    this.dropBody = drop;
    this.matter.world.add(drop);
  }

  private onCarvePointer(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING') return;
    this.services.audio.unlock();
    this.carveAt(pointer.x, pointer.y);
  }

  private onCarveMove(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING' || !pointer.isDown) return;
    this.carveAt(pointer.x, pointer.y);
  }

  private carveAt(worldX: number, worldY: number): void {
    if (
      worldX < ASH_MIN_X - this.params.brushRadius ||
      worldX > ASH_MAX_X + this.params.brushRadius ||
      worldY < ASH_MIN_Y - this.params.brushRadius ||
      worldY > ASH_MAX_Y + this.params.brushRadius
    ) {
      return;
    }

    const carved = this.digGrid.carveCircle(worldX, worldY, this.params.brushRadius);
    if (carved.length > 0) {
      this.hasCarved = true;
      for (const cell of carved) {
        const body = this.cellBodies.get(cell.key);
        if (body) {
          this.matter.world.remove(body);
          this.cellBodies.delete(cell.key);
        }
      }
      this.updateStatus();
    }

    if (this.ashRt) {
      const brushKey = `${BRUSH_TEX_KEY}_${this.params.brushRadius}`;
      this.ashRt.erase(brushKey, worldX - ASH_MIN_X, worldY - ASH_MIN_Y);
    }
  }

  private renderOverlayEntities(): void {
    if (!this.worldGfx) return;
    const g = this.worldGfx;
    g.clear();

    const reduced = this.services.saveData.settings.reducedMotion;
    const pulse = reduced ? 1 : 0.85 + Math.sin(this.pulseSec * 5.2) * 0.15;

    // Queen's Sealed Letter Goal
    const goal = this.params.sealGoal;
    g.fillStyle(0xf59e0b, 0.22);
    g.fillCircle(goal.x, goal.y, goal.radius + 5);
    g.fillStyle(0xfef3c7, 0.95);
    g.fillRoundedRect(goal.x - 24, goal.y - 16, 48, 32, 5);
    g.lineStyle(2, 0xb45309, 1);
    g.strokeRoundedRect(goal.x - 24, goal.y - 16, 48, 32, 5);
    // Crimson wax seal in center of letter
    g.fillStyle(0xbe123c, 1);
    g.fillCircle(goal.x, goal.y, 7);
    g.fillStyle(0xfda4af, 1);
    g.fillRect(goal.x - 2, goal.y - 2, 4, 4);

    // Ember Hazards (distinct jagged spiked star + pulsing crimson telegraph for color-blind safety)
    for (const h of this.params.emberHazards) {
      g.fillStyle(0xdc2626, 0.28 * pulse);
      g.fillCircle(h.x, h.y, h.radius + 6);

      // 8-point jagged star silhouette
      const pts: Phaser.Geom.Point[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + (reduced ? 0 : this.pulseSec * 0.6);
        const rad = i % 2 === 0 ? h.radius + 2 : h.radius * 0.58;
        pts.push(new Phaser.Geom.Point(h.x + Math.cos(a) * rad, h.y + Math.sin(a) * rad));
      }
      g.fillStyle(0x7f1d1d, 1);
      g.fillPoints(pts, true);
      g.lineStyle(2, 0xf43f5e, 1);
      g.strokePoints(pts, true);
      g.fillStyle(0xfde047, 0.95);
      g.fillCircle(h.x, h.y, 4);
    }

    // Golden trail + Light Drop
    for (let i = 0; i < this.dropTrail.length; i++) {
      const pt = this.dropTrail[i];
      const frac = (i + 1) / this.dropTrail.length;
      g.fillStyle(0xfbbf24, frac * 0.35);
      g.fillCircle(pt.x, pt.y, 4 + frac * 5);
    }

    if (this.dropBody) {
      const dx = this.dropBody.position.x;
      const dy = this.dropBody.position.y;
      g.fillStyle(0xf59e0b, 0.35);
      g.fillCircle(dx, dy, 16);
      g.fillStyle(0xfbbf24, 1);
      g.fillCircle(dx, dy, 11);
      g.fillStyle(0xffffff, 0.95);
      g.fillCircle(dx - 3, dy - 3, 4);
    }
  }

  private updateStatus(): void {
    const pct = Math.round((1 - this.digGrid.getFilledCount() / this.digGrid.getTotalCells()) * 100);
    this.setStatusPill({
      ar: `رماد الأرشيف • المحفور ${pct}%`,
      en: `Archive Ash • Carved ${pct}%`
    });
  }

  private mountBottomHint(stuck = false): void {
    const slot = this.getBottomSlot();
    if (!slot) return;
    slot.replaceChildren();
    const note = document.createElement('div');
    note.className = 'kol-choice-bridge';
    note.style.textAlign = 'center';
    note.textContent = this.services.i18n.t(
      stuck
        ? {
            ar: 'توقفت القطرة! احفر تحتها أو اضغط ↻ لإعادة فورية',
            en: 'Drop stalled! Carve beneath it or tap ↻ for instant retry'
          }
        : {
            ar: 'امسح الرماد بإصبعك لتنزلق قطرة النور نحو رسالة الملكة دون لمس الجمر',
            en: 'Carve the ash to guide the light drop to the Queen’s letter without touching embers'
          }
    );
    slot.append(note);
  }
}
