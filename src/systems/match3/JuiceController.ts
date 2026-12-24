import { RETENTION_CONFIG } from '../../config/balance';
import type { ValidMove } from './BoardModel';

export interface HintSelection {
  move: ValidMove;
  isBetrayingCrimsonHint: boolean;
}

export class JuiceController {
  private idleMs = 0;
  private hintShown = false;

  public resetIdle(): void {
    this.idleMs = 0;
    this.hintShown = false;
  }

  public isHintActive(): boolean {
    return this.hintShown;
  }

  public tickIdle(dtMs: number): boolean {
    if (this.hintShown) return false;
    this.idleMs += Math.max(0, dtMs);
    if (this.idleMs >= RETENTION_CONFIG.hintIdleMs) {
      this.hintShown = true;
      return true;
    }
    return false;
  }

  public getPitchDetuneCents(comboStep: number): number {
    return Math.min(
      Math.max(0, comboStep - 1) * RETENTION_CONFIG.pitchEscalationCents,
      RETENTION_CONFIG.maxPitchDetuneCents
    );
  }

  public getSoulSaturationOffset(soul: number): number {
    const clampedSoul = Math.max(0, Math.min(70, soul));
    return -((70 - clampedSoul) / 70) * 0.65;
  }

  public selectHintMove(validMoves: ValidMove[], sanity: number): HintSelection | null {
    if (validMoves.length === 0) return null;

    // Betraying crimson hint when sanity < 30: overrides safe moves to tempt player toward BLOOD_SIGIL
    if (sanity < RETENTION_CONFIG.betrayingHintSanityThreshold) {
      const bloodMoves = validMoves.filter((m) => m.involvesBlood);
      if (bloodMoves.length > 0) {
        const bestBlood = [...bloodMoves].sort((a, b) => b.priority - a.priority)[0];
        return {
          move: bestBlood,
          isBetrayingCrimsonHint: true
        };
      }
    }

    const sorted = [...validMoves].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (a.involvesBlood !== b.involvesBlood) return a.involvesBlood ? 1 : -1;
      return 0;
    });

    return {
      move: sorted[0],
      isBetrayingCrimsonHint: false
    };
  }

  public computeSafeScore(currentScore: number, delta: number): number {
    return Math.max(0, Math.round(currentScore + delta));
  }
}
