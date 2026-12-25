import { createDefaultVitals, VITAL_DEFAULTS } from '../config/balance';
import type { PrincessVitalsState, SpellRuleEffect } from '../types/gameTypes';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export const MAX_OFFLINE_RECOVERY_HOURS = 48;

export interface OfflineRecoveryOptions {
  bypassClockGuard?: boolean;
}

export interface OfflineRecoveryResult {
  deltaHours: number;
  hpRecovered: number;
  manaRecovered: number;
  fatigueRelieved: number;
  isStillExhaustedNextDay: boolean;
  clockRollbackDetected?: boolean;
}

export interface ElixirResult {
  used: boolean;
  hpBefore: number;
  hpAfter: number;
  manaBefore: number;
  manaAfter: number;
  fatigueBefore: number;
  fatigueAfter: number;
  elixirsRemaining: number;
}

export interface VitalsStepResult {
  collapsed: boolean;
  lowMana: boolean;
  highFatigue: boolean;
  spellPowerMultiplier: number;
}

export class PrincessVitalsSystem {
  private readonly state: PrincessVitalsState;

  constructor(initialState?: PrincessVitalsState) {
    this.state = initialState ?? createDefaultVitals();
  }

  public getState(): PrincessVitalsState {
    return this.state;
  }

  public isLowMana(): boolean {
    return this.state.mana < VITAL_DEFAULTS.lowManaThreshold;
  }

  public getSpellPowerMultiplier(): number {
    return this.isLowMana() ? VITAL_DEFAULTS.lowManaSpellPowerMultiplier : 1.0;
  }

  public isCollapsed(): boolean {
    return this.state.hp <= 0;
  }

  public isHighFatigue(): boolean {
    return this.state.fatigue >= 70;
  }

  public recordNormalMove(castingSpellWhileLowMana = false): VitalsStepResult {
    let fatigueDelta = VITAL_DEFAULTS.fatiguePerMove;
    if (castingSpellWhileLowMana && this.isLowMana()) {
      fatigueDelta += VITAL_DEFAULTS.fatigueSpikeLowManaMove;
    }
    this.state.fatigue = clamp(round2(this.state.fatigue + fatigueDelta), 0, this.state.maxFatigue);
    return this.buildStepResult();
  }

  public applySpellEffect(
    effect: Pick<SpellRuleEffect, 'hpDelta' | 'manaDelta' | 'fatigueSpike'>,
    includeLowManaSpike = true
  ): VitalsStepResult {
    const wasLowMana = this.isLowMana();
    this.state.hp = clamp(round2(this.state.hp + effect.hpDelta), 0, this.state.maxHp);
    this.state.mana = clamp(round2(this.state.mana + effect.manaDelta), 0, this.state.maxMana);

    let fatigueGain = Math.max(0, effect.fatigueSpike);
    if (includeLowManaSpike && wasLowMana && effect.manaDelta < 0) {
      fatigueGain += VITAL_DEFAULTS.fatigueSpikeLowManaMove;
    }
    this.state.fatigue = clamp(round2(this.state.fatigue + fatigueGain), 0, this.state.maxFatigue);

    return this.buildStepResult();
  }

  public applySafeMatchManaTick(amount = 1): void {
    this.state.mana = clamp(round2(this.state.mana + Math.max(0, amount)), 0, this.state.maxMana);
  }

  public recordCollapseOrLoss(): VitalsStepResult {
    this.state.fatigue = clamp(
      round2(this.state.fatigue + VITAL_DEFAULTS.fatigueSpikeOnLoss),
      0,
      this.state.maxFatigue
    );
    return this.buildStepResult();
  }

  public reviveForRetry(): void {
    this.state.hp = clamp(
      Math.max(this.state.hp, VITAL_DEFAULTS.hpOnRetryAfterCollapse),
      0,
      this.state.maxHp
    );
  }

  public restoreAfterMotherEcho(restoreHp: number): void {
    this.state.hp = clamp(Math.max(this.state.hp, restoreHp), 0, this.state.maxHp);
  }

  public useElixir(): ElixirResult {
    const hpBefore = this.state.hp;
    const manaBefore = this.state.mana;
    const fatigueBefore = this.state.fatigue;

    if (this.state.elixirs <= 0) {
      return {
        used: false,
        hpBefore,
        hpAfter: hpBefore,
        manaBefore,
        manaAfter: manaBefore,
        fatigueBefore,
        fatigueAfter: fatigueBefore,
        elixirsRemaining: 0
      };
    }

    this.state.elixirs -= 1;
    this.state.hp = clamp(round2(this.state.hp + VITAL_DEFAULTS.elixirRestoreHp), 0, this.state.maxHp);
    this.state.mana = clamp(
      round2(this.state.mana + VITAL_DEFAULTS.elixirRestoreMana),
      0,
      this.state.maxMana
    );
    this.state.fatigue = clamp(
      round2(this.state.fatigue - VITAL_DEFAULTS.elixirFatigueRelief),
      0,
      this.state.maxFatigue
    );

    return {
      used: true,
      hpBefore,
      hpAfter: this.state.hp,
      manaBefore,
      manaAfter: this.state.mana,
      fatigueBefore,
      fatigueAfter: this.state.fatigue,
      elixirsRemaining: this.state.elixirs
    };
  }

  public applyOfflineRecovery(
    nowMs = Date.now(),
    options: OfflineRecoveryOptions = {}
  ): OfflineRecoveryResult {
    const maxSeen = Math.max(
      this.state.lastSessionAt,
      this.state.maxSeenWallClockMs ?? this.state.lastSessionAt
    );

    if (!options.bypassClockGuard && (nowMs < maxSeen || nowMs < this.state.lastSessionAt)) {
      // Device wall clock moved backward: prevent negative or replay-manipulated recovery
      this.state.lastSessionAt = nowMs;
      this.state.maxSeenWallClockMs = maxSeen;
      return {
        deltaHours: 0,
        hpRecovered: 0,
        manaRecovered: 0,
        fatigueRelieved: 0,
        isStillExhaustedNextDay: false,
        clockRollbackDetected: true
      };
    }

    const rawDeltaHours = Math.max(0, (nowMs - this.state.lastSessionAt) / 3_600_000);
    const deltaHours = Math.min(rawDeltaHours, MAX_OFFLINE_RECOVERY_HOURS);
    const prevHp = this.state.hp;
    const prevMana = this.state.mana;
    const prevFatigue = this.state.fatigue;

    this.state.hp = clamp(
      round2(this.state.hp + deltaHours * VITAL_DEFAULTS.hpRegenPerHourOffline),
      0,
      this.state.maxHp
    );
    this.state.mana = clamp(
      round2(this.state.mana + deltaHours * VITAL_DEFAULTS.manaRegenPerHourOffline),
      0,
      this.state.maxMana
    );
    this.state.fatigue = clamp(
      round2(this.state.fatigue - deltaHours * VITAL_DEFAULTS.fatigueDecayPerHourOffline),
      0,
      this.state.maxFatigue
    );
    this.state.lastSessionAt = nowMs;
    this.state.maxSeenWallClockMs = options.bypassClockGuard ? nowMs : Math.max(maxSeen, nowMs);

    const isStillExhaustedNextDay =
      deltaHours >= 8 && this.state.fatigue >= VITAL_DEFAULTS.nextDayExhaustionFatigueThreshold;

    return {
      deltaHours: round2(deltaHours),
      hpRecovered: round2(this.state.hp - prevHp),
      manaRecovered: round2(this.state.mana - prevMana),
      fatigueRelieved: round2(prevFatigue - this.state.fatigue),
      isStillExhaustedNextDay,
      clockRollbackDetected: false
    };
  }

  private buildStepResult(): VitalsStepResult {
    return {
      collapsed: this.isCollapsed(),
      lowMana: this.isLowMana(),
      highFatigue: this.isHighFatigue(),
      spellPowerMultiplier: this.getSpellPowerMultiplier()
    };
  }
}
