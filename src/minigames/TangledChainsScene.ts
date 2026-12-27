import Phaser from 'phaser';
import { CompanionSystem } from '../core/world/CompanionSystem';
import { WorldStateSystem } from '../core/world/WorldStateSystem';
import type { LocalizedText } from '../types/gameTypes';
import { BaseMiniGameScene } from './BaseMiniGameScene';
import {
  analyzeChainCrossings,
  computeSocketPositions,
  evaluateClinicPreservation,
  swapSocketEndpoints,
  type ChainEdge,
  type SocketPoint
} from './math/chainGeometry';

interface TangledChainsParams {
  socketCount: number;
  circleCenter: { x: number; y: number };
  circleRadius: number;
  chains: ChainEdge[];
  initialMovesTarget: number;
}

export class TangledChainsScene extends BaseMiniGameScene {
  private params!: TangledChainsParams;
  private sockets: SocketPoint[] = [];
  private chains: ChainEdge[] = [];
  private movesUsed = 0;
  private effectiveMovesTarget = 8;
  private clinicPreservedOnWin = false;

  private selectedSocket: number | null = null;
  private draggingFromSocket: number | null = null;
  private dragPointerPos: { x: number; y: number } | null = null;
  private zeroCrossingTimerMs = 0;

  private gfx?: Phaser.GameObjects.Graphics;
  private circleBackdrop?: Phaser.GameObjects.Image;
  private socketLabels: Phaser.GameObjects.Text[] = [];
  private clinicBadgeText?: Phaser.GameObjects.Text;
  private chainKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor() {
    super({ key: 'TangledChainsScene' });
  }

  protected getDefaultLevelId(): string {
    return 'w3_mg1';
  }

  protected getTitleLocalized(): LocalizedText {
    return { ar: 'سلاسل الأسوار الرونية', en: 'Runic Rampart Chains' };
  }

  protected getBackdropHex(): string {
    return '#0F172A';
  }

  protected onMiniGameCreate(): void {
    const raw = (this.levelConfig.params ?? {}) as Partial<TangledChainsParams>;
    this.params = {
      socketCount: raw.socketCount ?? 8,
      circleCenter: raw.circleCenter ?? { x: 180, y: 340 },
      circleRadius: raw.circleRadius ?? 128,
      chains: (raw.chains ?? [
        { id: 'c1', startSocket: 0, endSocket: 4, role: 'clinic' },
        { id: 'c2', startSocket: 1, endSocket: 5, role: 'reserve' },
        { id: 'c3', startSocket: 2, endSocket: 6, role: 'reserve' },
        { id: 'c4', startSocket: 3, endSocket: 7, role: 'reserve' }
      ]).map((c) => ({ ...c })),
      initialMovesTarget: raw.initialMovesTarget ?? 8
    };

    // Ensure c1 carries clinic role if omitted in custom configs
    if (this.params.chains.length > 0 && !this.params.chains.some((c) => c.role === 'clinic')) {
      this.params.chains[0].role = 'clinic';
    }

    this.effectiveMovesTarget = CompanionSystem.getW3SoloFallbackMovesTarget(
      this.params.initialMovesTarget,
      this.services.saveData.worldState
    );
    this.clinicPreservedOnWin = false;

    this.sockets = computeSocketPositions(
      this.params.socketCount,
      this.params.circleCenter.x,
      this.params.circleCenter.y,
      this.params.circleRadius
    );
    this.chains = this.params.chains.map((c) => ({ ...c }));
    this.movesUsed = 0;
    this.selectedSocket = null;
    this.draggingFromSocket = null;
    this.dragPointerPos = null;
    this.zeroCrossingTimerMs = 0;
    this.socketLabels = [];

    this.circleBackdrop = this.add
      .image(this.params.circleCenter.x, this.params.circleCenter.y, 'magic_circle')
      .setScale(0.95)
      .setAlpha(0.28)
      .setTint(0x64748b)
      .setDepth(1);

    this.gfx = this.add.graphics().setDepth(10);

    // Distinct color-blind safe '+' badge rendered along the Astral clinic chain midpoint
    this.clinicBadgeText = this.add
      .text(this.params.circleCenter.x, this.params.circleCenter.y, '+', {
        fontFamily: 'Cairo, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#f0fdfa',
        backgroundColor: '#0f766e',
        padding: { x: 4, y: 0 }
      })
      .setOrigin(0.5)
      .setDepth(15);

    // Crisp socket index badges (1..8) for keyboard & visual clarity
    for (const s of this.sockets) {
      const label = this.add
        .text(s.x, s.y, String(s.index + 1), {
          fontFamily: 'Cairo, sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#fef3c7'
        })
        .setOrigin(0.5)
        .setDepth(16);
      this.socketLabels.push(label);
    }

    this.renderBoard();
    this.updateCrossingStatus();
    this.mountBottomHint();

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);

    this.chainKeyHandler = (event: KeyboardEvent) => {
      if (this.phase !== 'PLAYING') return;
      const digit = Number(event.key);
      if (digit >= 1 && digit <= this.params.socketCount) {
        this.handleSocketTap(digit - 1);
      }
    };
    this.input.keyboard?.on('keydown', this.chainKeyHandler);
  }

  protected onMiniGameStart(): void {
    this.updateCrossingStatus();
  }

  protected onLanguageChanged(): void {
    this.updateCrossingStatus();
    this.mountBottomHint();
  }

  public update(_time: number, delta: number): void {
    if (this.disposed) return;
    const dt = Math.min(delta / 1000, 0.05);

    if (this.circleBackdrop && !this.services.saveData.settings.reducedMotion && this.phase === 'PLAYING') {
      this.circleBackdrop.rotation += 0.06 * dt;
    }

    if (this.phase === 'PLAYING') {
      const analysis = analyzeChainCrossings(this.chains, this.sockets);
      if (analysis.totalCrossings === 0) {
        this.zeroCrossingTimerMs += dt * 1000;
        if (this.zeroCrossingTimerMs >= 300) {
          const clinicEval = evaluateClinicPreservation(
            this.chains,
            this.sockets,
            this.movesUsed,
            this.effectiveMovesTarget
          );
          this.clinicPreservedOnWin = clinicEval.clinicPreserved;
          if (this.clinicPreservedOnWin) {
            WorldStateSystem.setFact(this.services.saveData.worldState, 'w3_mg1_clinic_preserved');
          }
          this.circleBackdrop?.setTint(this.clinicPreservedOnWin ? 0x14b8a6 : 0xf59e0b).setAlpha(0.75);
          this.services.audio.playFreezeChime();
          // Exceeding moves target NEVER blocks winning or advancing naturally to w3_choice!
          this.triggerWin();
        }
      } else {
        this.zeroCrossingTimerMs = 0;
      }
    }
  }

  protected onMiniGameCleanup(): void {
    this.input.off('pointerdown', this.onPointerDown, this);
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    if (this.chainKeyHandler) {
      this.input.keyboard?.off('keydown', this.chainKeyHandler);
      this.chainKeyHandler = null;
    }
    this.socketLabels.forEach((l) => l.destroy());
    this.socketLabels = [];
    this.clinicBadgeText?.destroy();
    this.clinicBadgeText = undefined;
  }

  private findSocketAt(x: number, y: number): number | null {
    for (const s of this.sockets) {
      if (Math.hypot(x - s.x, y - s.y) <= 26) {
        return s.index;
      }
    }
    return null;
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING') return;
    this.services.audio.unlock();
    const hit = this.findSocketAt(pointer.x, pointer.y);
    if (hit === null) {
      this.selectedSocket = null;
      this.renderBoard();
      return;
    }

    this.draggingFromSocket = hit;
    this.dragPointerPos = { x: pointer.x, y: pointer.y };
    this.renderBoard();
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING' || this.draggingFromSocket === null || !pointer.isDown) return;
    this.dragPointerPos = { x: pointer.x, y: pointer.y };
    this.renderBoard();
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.phase !== 'PLAYING' || this.draggingFromSocket === null) return;
    const from = this.draggingFromSocket;
    this.draggingFromSocket = null;
    this.dragPointerPos = null;

    const target = this.findSocketAt(pointer.x, pointer.y);
    if (target !== null && target !== from) {
      this.selectedSocket = null;
      this.performSwap(from, target);
    } else {
      // Treat release on same socket as a tap-select / tap-swap!
      this.handleSocketTap(from);
    }
  }

  private handleSocketTap(socketIndex: number): void {
    if (this.selectedSocket === null) {
      this.selectedSocket = socketIndex;
      this.services.audio.playUiClick();
      this.renderBoard();
      return;
    }
    if (this.selectedSocket === socketIndex) {
      this.selectedSocket = null;
      this.renderBoard();
      return;
    }
    const from = this.selectedSocket;
    this.selectedSocket = null;
    this.performSwap(from, socketIndex);
  }

  private performSwap(fromSocket: number, toSocket: number): void {
    const res = swapSocketEndpoints(this.chains, fromSocket, toSocket);
    if (!res.swapped) {
      this.services.audio.playCancelFizzle();
      this.renderBoard();
      return;
    }

    const prevCrossings = analyzeChainCrossings(this.chains, this.sockets).totalCrossings;
    this.chains = res.chains;
    this.movesUsed += 1;
    const nextCrossings = analyzeChainCrossings(this.chains, this.sockets).totalCrossings;

    if (nextCrossings < prevCrossings) {
      this.services.audio.playMatchPop(Math.max(1, 7 - nextCrossings));
    } else {
      this.services.audio.playUiClick();
    }

    this.renderBoard();
    this.updateCrossingStatus();
  }

  private renderBoard(): void {
    if (!this.gfx) return;
    const g = this.gfx;
    g.clear();

    const { circleCenter, circleRadius } = this.params;
    const analysis = analyzeChainCrossings(this.chains, this.sockets);

    // Carved gate ring
    g.lineStyle(3, analysis.totalCrossings === 0 ? 0xf59e0b : 0x475569, 0.85);
    g.strokeCircle(circleCenter.x, circleCenter.y, circleRadius);

    // Draw chains: clinic (`role === 'clinic'`) uses unmistakable teal #14B8A6 + '+' badge (color-blind safe)
    for (const chain of this.chains) {
      const a = this.sockets[chain.startSocket];
      const b = this.sockets[chain.endSocket];
      if (!a || !b) continue;

      const isCrossed = analysis.crossedChainIds.has(chain.id);
      const isClinic = chain.role === 'clinic';

      if (isClinic && this.clinicBadgeText) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        this.clinicBadgeText.setPosition(mx, my);
        this.clinicBadgeText.setBackgroundColor(isCrossed ? '#991b1b' : '#0f766e');
      }

      if (isCrossed) {
        // Dashed notched crimson/teal-warning line (color-blind safe distinct pattern!)
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(4, Math.floor(dist / 12));
        g.lineStyle(isClinic ? 5 : 4, isClinic ? 0xf43f5e : 0xdc2626, 0.95);
        for (let i = 0; i < steps; i += 2) {
          const t0 = i / steps;
          const t1 = Math.min(1, (i + 1.2) / steps);
          g.beginPath();
          g.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0);
          g.lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
          g.strokePath();
        }
      } else if (isClinic) {
        // Solid glowing teal #14B8A6 clinic line
        g.lineStyle(8, 0x14b8a6, 0.3);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.strokePath();

        g.lineStyle(4, 0x14b8a6, 1);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.strokePath();
      } else {
        // Solid double-glowing golden reserve chain
        g.lineStyle(7, 0xf59e0b, 0.25);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.strokePath();

        g.lineStyle(3.5, 0xfbbf24, 0.98);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.strokePath();
      }
    }

    // Active drag guide line
    if (this.draggingFromSocket !== null && this.dragPointerPos) {
      const src = this.sockets[this.draggingFromSocket];
      g.lineStyle(2.5, 0x38bdf8, 0.9);
      g.beginPath();
      g.moveTo(src.x, src.y);
      g.lineTo(this.dragPointerPos.x, this.dragPointerPos.y);
      g.strokePath();
    }

    // Draw the 8 anchor sockets
    for (const s of this.sockets) {
      const isSelected = this.selectedSocket === s.index || this.draggingFromSocket === s.index;
      g.fillStyle(0x09090b, 1);
      g.fillCircle(s.x, s.y, 19);
      g.fillStyle(isSelected ? 0x0284c7 : 0x1e293b, 1);
      g.fillCircle(s.x, s.y, 16);
      g.lineStyle(2.5, isSelected ? 0xfef08a : 0x94a3b8, 1);
      g.strokeCircle(s.x, s.y, 16);
    }
  }

  private updateCrossingStatus(): void {
    const analysis = analyzeChainCrossings(this.chains, this.sockets);
    const clinicTagAr = analysis.clinicCrossed ? '⚠ +العيادة' : '✓ +العيادة';
    const clinicTagEn = analysis.clinicCrossed ? '⚠ +Clinic' : '✓ +Clinic';
    this.setStatusPill({
      ar: `التقاطعات: ${analysis.totalCrossings} • النقلات: ${this.movesUsed}/${this.effectiveMovesTarget} • ${clinicTagAr}`,
      en: `Crossings: ${analysis.totalCrossings} • Moves: ${this.movesUsed}/${this.effectiveMovesTarget} • ${clinicTagEn}`
    });
  }

  private mountBottomHint(): void {
    const slot = this.getBottomSlot();
    if (!slot) return;
    slot.replaceChildren();
    const note = document.createElement('div');
    note.className = 'kol-choice-bridge';
    note.style.textAlign = 'center';
    note.textContent = this.services.i18n.t({
      ar: `فكّي كل التقاطعات لحفظ خطّ العيادة (+) خلال ${this.effectiveMovesTarget} نقلات (وتتقدّمين إلى القرار حتى إن تجاوزتِ الهدف).`,
      en: `Untangle all chains to preserve the clinic line (+) within ${this.effectiveMovesTarget} moves (you still advance if over target).`
    });
    slot.append(note);
  }
}
