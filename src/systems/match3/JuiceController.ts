import { RETENTION_CONFIG } from '../../config/balance';
import type { ValidMove } from './BoardModel';

export const REMAINING_MOVE_BONUS_SCORE = 150;
export const CASCADE_BONUS_MIN_STEPS = 3;
export const CASCADE_BONUS_MANA_RESTORE = 4;
export const CASCADE_BONUS_HIT_STOP_MS = 35;

export function computeRemainingMovesBonus(remainingMoves: number): number {
  const cleanMoves = Math.max(0, Math.floor(remainingMoves));
  return cleanMoves * REMAINING_MOVE_BONUS_SCORE;
}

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

    // Betraying crimson hint when sanity < 30: overrides safe moves to tempt player toward corrupted tiles
    if (sanity < RETENTION_CONFIG.betrayingHintSanityThreshold) {
      const corruptedMoves = validMoves.filter((m) => m.involvesCorrupted);
      if (corruptedMoves.length > 0) {
        const bestCorrupted = [...corruptedMoves].sort((a, b) => b.priority - a.priority)[0];
        return {
          move: bestCorrupted,
          isBetrayingCrimsonHint: true
        };
      }
    }

    const sorted = [...validMoves].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (a.involvesCorrupted !== b.involvesCorrupted) return a.involvesCorrupted ? 1 : -1;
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
