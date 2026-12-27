import Phaser from 'phaser';
import type { LocalizedText } from '../types/gameTypes';
import { BaseMiniGameScene } from './BaseMiniGameScene';
import { ChalkStrokeBuilder } from './math/chalkGeometry';
import { CAT_HAZARD, CAT_RUNE_WALL, CAT_TARGET, CAT_TERRAIN } from './physicsCategories';

interface ProtectDrawParams {
  maxChalkLength: number;
  surviveSeconds: number;
  hazardCount: number;
  targetPosition: { x: number; y: number };
  hazardSpawner: { x: number; y: number };
}

type ProtectSubState = 'DRAWING' | 'SIMULATING';

export class ProtectDrawScene extends BaseMiniGameScene {
  private subState: ProtectSubState = 'DRAWING';
  private params!: ProtectDrawParams;
  private builder!: ChalkStrokeBuilder;
  private isDrawing = false;
  private surviveRemaining = 6;
  private lastWholeSecond = 6;

  private chalkGfx?: Phaser.GameObjects.Graphics;
  private worldGfx?: Phaser.GameObjects.Graphics;
  private targetBody: MatterJS.BodyType | null = null;
  private chalkCompoundBody: MatterJS.BodyType | null = null;
  private hazardBodies: MatterJS.BodyType[] = [];
  private staticWalls: MatterJS.BodyType[] = [];
  private collisionHandler: ((e: Phaser.Physics.Matter.Events.CollisionStartEvent) => void) | null =
    null;

  constructor() {
    super({
      key: 'ProtectDrawScene',
      physics: {
        default: 'matter',
        matter: {
          gravity: { x: 0, y: 0.72 },
          enableSleeping: false
        }
      }
    });
  }

  protected getDefaultLevelId(): string {
    return 'w1_mg1';
  }

  protected getTitleLocalized(): LocalizedText {
    return { ar: 'طباشير الختم — حماية الفانوس', en: 'Runic Chalk — Shield the Lantern' };
  }

  protected getBackdropHex(): string {
    return '#211C22';
  }

  protected onMiniGameCreate(): void {
    const raw = (this.levelConfig.params ?? {}) as Partial<ProtectDrawParams>;
    this.params = {
      maxChalkLength: raw.maxChalkLength ?? 400,
      surviveSeconds: raw.surviveSeconds ?? 6,
      hazardCount: raw.hazardCount ?? 6,
      targetPosition: raw.targetPosition ?? { x: 180, y: 460 },
      hazardSpawner: raw.hazardSpawner ?? { x: 180, y: 130 }
    };

    this.subState = 'DRAWING';
    this.isDrawing = false;
    this.surviveRemaining = this.params.surviveSeconds;
    this.lastWholeSecond = Math.ceil(this.surviveRemaining);
    this.chalkCompoundBody = null;
    this.hazardBodies = [];
    this.staticWalls = [];

    this.builder = new ChalkStrokeBuilder({
      minSegmentLength: 14,
      maxChalkLength: this.params.maxChalkLength,
      minAcceptLength: 28,
      strokeWidth: 10,
      protectedZones: [
        { x: this.params.targetPosition.x, y: this.params.targetPosition.y, radius: 28 },
        { x: this.params.hazardSpawner.x, y: this.params.hazardSpawner.y, radius: 26 }
      ],
      bounds: { minX: 16, maxX: 344, minY: 78, maxY: 575 }
    });

    // Background runic circle
    this.add
      .image(180, 340, 'magic_circle')
      .setScale(0.92)
      .setAlpha(0.18)
      .setTint(0xbe123c)
      .setDepth(1);

    this.worldGfx = this.add.graphics().setDepth(10);
    this.chalkGfx = this.add.graphics().setDepth(12);

    this.createArenaBodies();
    this.renderStaticAndDynamicVisuals();
    this.updateChalkStatusPill();
    this.mountBottomHint();

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);

    this.collisionHandler = (event) => {
      if (this.phase !== 'PLAYING' || this.subState !== 'SIMULATING' || !this.targetBody) return;
      for (const pair of event.pairs) {
        const parentA = pair.bodyA.parent ?? pair.bodyA;
        const parentB = pair.bodyB.parent ?? pair.bodyB;
        const isTargetA = parentA === this.targetBody;
        const isTargetB = parentB === this.targetBody;
        if (!isTargetA && !isTargetB) continue;

        const other = isTargetA ? parentB : parentA;
        if (other.collisionFilter.category === CAT_HAZARD) {
          this.triggerLoss();
          return;
        }
      }
    };
    this.matter.world.on('collisionstart', this.collisionHandler);
  }

  protected onMiniGameStart(): void {
    // Stay paused during DRAWING so chalk & lantern wait until stroke is released
    this.subState = 'DRAWING';
    this.setPhysicsPaused(true);
    this.updateChalkStatusPill();
  }

  protected onMiniGamePauseChanged(paused: boolean): void {
    if (!paused && this.subState === 'DRAWING') {
      // Keep physics paused while player hasn't finished drawing yet!
      this.matter.world.pause();
    }
  }

  protected onLanguageChanged(): void {
    this.mountBottomHint();
    if (this.subState === 'DRAWING') this.updateChalkStatusPill();
    else this.updateCountdownStatusPill();
  }

  public update(_time: number, delta: number): void {
    if (this.disposed) return;
    const dt = Math.min(delta / 1000, 0.05);

    if (this.phase === 'PLAYING' && this.subState === 'SIMULATING') {
      this.surviveRemaining = Math.max(0, this.surviveRemaining - dt);
      const curSec = Math.ceil(this.surviveRemaining);
      if (curSec < this.lastWholeSecond && curSec > 0) {
        this.lastWholeSecond = curSec;
        this.services.audio.playMatchPop(Math.max(1, 7 - curSec));
      }
      this.updateCountdownStatusPill();

      // Apply swarm steering forces toward spirit lantern
      if (this.targetBody) {
        const tx = this.targetBody.position.x;
        const ty = this.targetBody.position.y;

        for (const hb of this.hazardBodies) {
          const dx = tx - hb.position.x;
          const dy = ty - hb.position.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          const maxForce = 0.0018;
          this.matter.body.applyForce(hb, new Phaser.Math.Vector2(hb.position.x, hb.position.y), new Phaser.Math.Vector2(
            (dx / len) * maxForce,
            (dy / len) * maxForce
          ));
        }

        if (this.targetBody.position.y > 620) {
          this.triggerLoss();
          return;
        }
      }

      if (this.surviveRemaining <= 0) {
        this.triggerWin();
        return;
      }
    }

    this.renderStaticAndDynamicVisuals();
  }

  protected onMiniGameCleanup(): void {
    this.input.off('pointerdown', this.onPointerDown, this);
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    if (this.collisionHandler && this.matter?.world) {
      this.matter.world.off('collisionstart', this.collisionHandler);
    }
    this.collisionHandler = null;
    this.hazardBodies = [];
    this.staticWalls = [];
    this.chalkCompoundBody = null;
    this.targetBody = null;
  }

  private createArenaBodies(): void {
    const { targetPosition } = this.params;

    // Boundary side walls + pedestal shelf under the lantern so it balances cleanly
    const wallOpts = {
      isStatic: true,
      friction: 0.6,
      restitution: 0.3,
      collisionFilter: {
        group: 0,
        category: CAT_TERRAIN,
        mask: CAT_TARGET | CAT_RUNE_WALL | CAT_HAZARD
      }
    };

    const leftWall = this.matter.add.rectangle(8, 340, 16, 560, wallOpts);
    const rightWall = this.matter.add.rectangle(352, 340, 16, 560, wallOpts);
    const floorWall = this.matter.add.rectangle(180, 584, 340, 20, wallOpts);
    // Wide medieval stone altar shelf under the lantern so protective chalk domes rest cleanly on both sides
    const pedestal = this.matter.add.rectangle(targetPosition.x, targetPosition.y + 30, 180, 18, wallOpts);
    this.staticWalls.push(leftWall, rightWall, floorWall, pedestal);

    // Spirit Lantern target body
    const targetBody = this.matter.bodies.circle(targetPosition.x, targetPosition.y, 18, {
      friction: 0.5,
      restitution: 0.2,
      density: 0.004,
      collisionFilter: {
        group: 0,
        category: CAT_TARGET,
        mask: CAT_TERRAIN | CAT_RUNE_WALL | CAT_HAZARD
      }
    });
    this.targetBody = targetBody;
    this.matter.world.add(targetBody);
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING' || this.subState !== 'DRAWING') return;
    this.services.audio.unlock();
    this.builder.reset();
    const res = this.builder.tryAddPoint({ x: pointer.x, y: pointer.y });
    this.isDrawing = res.added;
    this.updateChalkStatusPill();
    this.renderChalkPreview();
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (!this.isDrawing || !pointer.isDown || this.phase !== 'PLAYING' || this.subState !== 'DRAWING') {
      return;
    }
    const res = this.builder.tryAddPoint({ x: pointer.x, y: pointer.y });
    if (res.added) {
      this.updateChalkStatusPill();
      this.renderChalkPreview();
    }
  }

  private onPointerUp(): void {
    if (!this.isDrawing || this.phase !== 'PLAYING' || this.subState !== 'DRAWING') return;
    this.isDrawing = false;

    if (!this.builder.isAcceptableStroke()) {
      // Too short (<28px): discard and allow clean redraw without starting simulation
      this.builder.reset();
      this.services.audio.playUiClick();
      this.updateChalkStatusPill();
      this.renderChalkPreview();
      return;
    }

    this.commitChalkAndStartSimulation();
  }

  private commitChalkAndStartSimulation(): void {
    const segments = this.builder.getSegments();
    const chalkFilter = {
      group: 0,
      category: CAT_RUNE_WALL,
      mask: CAT_HAZARD | CAT_TERRAIN | CAT_TARGET
    };

    const parts = segments.map((seg) =>
      this.matter.bodies.rectangle(seg.midX, seg.midY, seg.length + 4, this.builder.strokeWidth, {
        angle: seg.angle,
        friction: 0.7,
        restitution: 0.2,
        collisionFilter: chalkFilter
      })
    );

    const compound = this.matter.body.create({
      parts,
      friction: 0.7,
      restitution: 0.2,
      density: 0.005,
      collisionFilter: chalkFilter
    });
    this.chalkCompoundBody = compound;
    this.matter.world.add(compound);

    // Spawn black seal sparks from fissure
    const { hazardSpawner, hazardCount } = this.params;
    for (let i = 0; i < hazardCount; i++) {
      const spread = (i - (hazardCount - 1) / 2) * 18;
      const body = this.matter.bodies.circle(
        hazardSpawner.x + spread,
        hazardSpawner.y + (i % 2) * 14,
        9,
        {
          friction: 0.05,
          frictionAir: 0.012,
          restitution: 0.78,
          density: 0.0022,
          collisionFilter: {
            group: 0,
            category: CAT_HAZARD,
            mask: CAT_TARGET | CAT_RUNE_WALL | CAT_TERRAIN | CAT_HAZARD
          }
        }
      );
      this.matter.body.setVelocity(body, {
        x: (i % 2 === 0 ? 1 : -1) * (1.2 + (i % 3) * 0.5),
        y: 2.2
      });
      this.matter.world.add(body);
      this.hazardBodies.push(body);
    }

    this.subState = 'SIMULATING';
    this.chalkGfx?.clear();
    this.services.audio.playFreezeChime();
    this.matter.world.resume();
    this.updateCountdownStatusPill();
    this.mountBottomHint();
  }

  private renderChalkPreview(): void {
    if (!this.chalkGfx) return;
    this.chalkGfx.clear();

    const pts = this.builder.getPoints();
    if (pts.length < 2) return;

    this.chalkGfx.lineStyle(12, 0xf59e0b, 0.35);
    this.chalkGfx.beginPath();
    this.chalkGfx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) this.chalkGfx.lineTo(pts[i].x, pts[i].y);
    this.chalkGfx.strokePath();

    this.chalkGfx.lineStyle(8, 0xfef3c7, 0.95);
    this.chalkGfx.beginPath();
    this.chalkGfx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) this.chalkGfx.lineTo(pts[i].x, pts[i].y);
    this.chalkGfx.strokePath();
  }

  private renderStaticAndDynamicVisuals(): void {
    if (!this.worldGfx) return;
    const g = this.worldGfx;
    g.clear();

    const { targetPosition, hazardSpawner } = this.params;

    // Pedestal & floor stone (matching exact 180x18 stone altar collider)
    g.fillStyle(0x3f3736, 1);
    g.fillRect(16, 574, 328, 20);
    g.fillStyle(0x574c48, 1);
    g.fillRect(targetPosition.x - 90, targetPosition.y + 21, 180, 18);
    g.lineStyle(2, 0xb45309, 0.7);
    g.strokeRect(targetPosition.x - 90, targetPosition.y + 21, 180, 18);

    // Hazard fissure portal at top
    g.fillStyle(0x4c0519, 0.85);
    g.fillCircle(hazardSpawner.x, hazardSpawner.y, 22);
    g.lineStyle(2, 0xbe123c, 0.9);
    g.strokeCircle(hazardSpawner.x, hazardSpawner.y, 24);
    g.fillStyle(0x09090b, 1);
    g.fillCircle(hazardSpawner.x, hazardSpawner.y, 12);

    // Subtle protected-zone guide rings during DRAWING
    if (this.subState === 'DRAWING') {
      g.lineStyle(1, 0xfbbf24, 0.35);
      g.strokeCircle(targetPosition.x, targetPosition.y, 28);
      g.lineStyle(1, 0xf43f5e, 0.35);
      g.strokeCircle(hazardSpawner.x, hazardSpawner.y, 26);
    }

    // Spirit Lantern target
    if (this.targetBody) {
      const tx = this.targetBody.position.x;
      const ty = this.targetBody.position.y;
      g.fillStyle(0xf59e0b, 0.25);
      g.fillCircle(tx, ty, 24);
      g.fillStyle(0x1c1917, 1);
      g.fillCircle(tx, ty, 17);
      g.fillStyle(0xfbbf24, 1);
      g.fillCircle(tx, ty, 13);
      g.fillStyle(0xfef9c3, 1);
      g.fillCircle(tx - 2, ty - 2, 6);
    }

    // Dynamic compound chalk wall (after committed)
    if (this.chalkCompoundBody) {
      const parts = this.chalkCompoundBody.parts;
      for (let i = 1; i < parts.length; i++) {
        const verts = parts[i].vertices;
        if (!verts || verts.length < 3) continue;
        g.fillStyle(0xfef3c7, 0.95);
        g.lineStyle(2, 0xf59e0b, 0.9);
        g.beginPath();
        g.moveTo(verts[0].x, verts[0].y);
        for (let k = 1; k < verts.length; k++) g.lineTo(verts[k].x, verts[k].y);
        g.closePath();
        g.fillPath();
        g.strokePath();
      }
    }

    // Black crimson spiked sparks
    for (const hb of this.hazardBodies) {
      const hx = hb.position.x;
      const hy = hb.position.y;
      g.fillStyle(0x09090b, 1);
      g.fillCircle(hx, hy, 9);
      g.lineStyle(2, 0xf43f5e, 1);
      g.strokeCircle(hx, hy, 9);
      // Spiked diamond silhouette for color-blind clarity
      g.fillStyle(0xfda4af, 1);
      g.fillRect(hx - 2, hy - 2, 4, 4);
    }
  }

  private updateChalkStatusPill(): void {
    const pct = Math.round(this.builder.getRemainingRatio() * 100);
    this.setStatusPill({
      ar: `الطباشير الروني: ${pct}%`,
      en: `Runic Chalk: ${pct}%`
    });
  }

  private updateCountdownStatusPill(): void {
    const sec = this.surviveRemaining.toFixed(1);
    this.setStatusPill({
      ar: `الصمود: ${sec} ث`,
      en: `Survive: ${sec}s`
    });
  }

  private mountBottomHint(): void {
    const slot = this.getBottomSlot();
    if (!slot) return;
    slot.replaceChildren();
    const note = document.createElement('div');
    note.className = 'kol-choice-bridge';
    note.style.textAlign = 'center';
    note.textContent =
      this.subState === 'SIMULATING'
        ? this.services.i18n.t({
            ar: 'الحارسة مَيس: «لا تتركي الفتحة مفتوحة! تماسكي يا ليلى!»',
            en: 'Warden Mays: "Do not leave the gap open! Hold steady, Layla!"'
          })
        : this.services.i18n.t({
            ar: 'الحارسة مَيس: «ارسمي قوسَ الطباشير فوق الفانوس ثم أفلتيه — لن أترككِ وحدكِ!»',
            en: 'Warden Mays: "Draw the chalk arc above the lantern and release — I will not leave you alone!"'
          });
    slot.append(note);
  }
}
