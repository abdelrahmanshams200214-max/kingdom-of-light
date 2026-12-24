import { GRIMOIRE_RULES, NARRATIVE_DEFAULTS } from '../config/balance';
import type { SpellLogEntry, SpellOutcome } from '../types/gameTypes';

export interface InsightBonusResult {
  triggered: boolean;
  knowledge: number;
  sanity: number;
}

export interface RecordSpellResult {
  entry: SpellLogEntry;
  isNewDiscovery: boolean;
  uniqueDiscoveredCount: number;
  insightBonus: InsightBonusResult;
}

export class SpellLogSystem {
  private readonly log: Record<string, SpellLogEntry>;
  private insightBonusClaimed: boolean;

  constructor(
    initialLog: Record<string, SpellLogEntry> = {},
    initialInsightBonusClaimed = false
  ) {
    this.log = initialLog;
    this.insightBonusClaimed = initialInsightBonusClaimed;
  }

  public recordAttempt(
    ruleId: string,
    pairKey: string,
    outcome: SpellOutcome,
    nowMs = Date.now()
  ): RecordSpellResult {
    const existing = this.log[ruleId];
    let isNewDiscovery = false;
    let entry: SpellLogEntry;

    if (existing) {
      existing.count += 1;
      existing.lastUsedAt = nowMs;
      existing.outcome = outcome;
      entry = existing;
    } else {
      isNewDiscovery = true;
      entry = {
        ruleId,
        pairKey,
        outcome,
        count: 1,
        firstDiscoveredAt: nowMs,
        lastUsedAt: nowMs
      };
      this.log[ruleId] = entry;
    }

    const uniqueDiscoveredCount = this.getDiscoveredCount();
    let insightBonus: InsightBonusResult = {
      triggered: false,
      knowledge: 0,
      sanity: 0
    };

    if (
      !this.insightBonusClaimed &&
      uniqueDiscoveredCount >= NARRATIVE_DEFAULTS.grimoireInsightThreshold
    ) {
      this.insightBonusClaimed = true;
      insightBonus = {
        triggered: true,
        knowledge: NARRATIVE_DEFAULTS.grimoireInsightReward.knowledge,
        sanity: NARRATIVE_DEFAULTS.grimoireInsightReward.sanity
      };
    }

    return {
      entry,
      isNewDiscovery,
      uniqueDiscoveredCount,
      insightBonus
    };
  }

  public getEntry(ruleId: string): SpellLogEntry | undefined {
    return this.log[ruleId];
  }

  public getEntries(): SpellLogEntry[] {
    return Object.values(this.log).sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  }

  public getLogMap(): Record<string, SpellLogEntry> {
    return this.log;
  }

  public getDiscoveredCount(): number {
    return Object.keys(this.log).length;
  }

  public getTotalRulesCount(): number {
    return GRIMOIRE_RULES.length;
  }

  public isInsightBonusClaimed(): boolean {
    return this.insightBonusClaimed;
  }
}
