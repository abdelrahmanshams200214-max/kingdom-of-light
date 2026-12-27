import rawV2Core from '../data/v2_core.json';
import type {
  CrimsonOverloadConfig,
  ElementDefinition,
  ElementType,
  ElementV2,
  LegacyElementMapping,
  LegacyElementType,
  LegacySpellLogMapping,
  LocalizedText,
  V2CoreSchemaData,
  WorldElementScheduleEntry
} from '../types/gameTypes';

export const V2_CORE_DATA: V2CoreSchemaData = rawV2Core as unknown as V2CoreSchemaData;

export const V2_ELEMENT_IDS: readonly ElementV2[] = [
  'FIRE',
  'WATER',
  'EARTH',
  'AIR',
  'LIGHT',
  'SHADOW'
] as const;

const V2_ELEMENT_SET: ReadonlySet<string> = new Set<string>(V2_ELEMENT_IDS);

export const V2_ELEMENTS: readonly ElementDefinition[] = V2_CORE_DATA.elements;

export const V2_ELEMENT_BY_ID: Record<ElementV2, ElementDefinition> = V2_ELEMENTS.reduce(
  (acc, el) => {
    acc[el.id] = el;
    return acc;
  },
  {} as Record<ElementV2, ElementDefinition>
);

export const CRIMSON_OVERLOAD_CONFIG: CrimsonOverloadConfig = V2_CORE_DATA.crimsonOverloadModifier;

export const LEGACY_ELEMENT_MIGRATION: Record<LegacyElementType, LegacyElementMapping> =
  V2_CORE_DATA.legacyElementMigration;

export const LEGACY_SPELL_LOG_MIGRATION: Record<string, LegacySpellLogMapping> =
  V2_CORE_DATA.legacySpellLogMigration;

export const WORLD_ELEMENT_SCHEDULE: readonly WorldElementScheduleEntry[] =
  V2_CORE_DATA.worldElementSchedule;

export const WORLD_SCHEDULE_BY_LEVEL_ID: Record<string, WorldElementScheduleEntry> =
  WORLD_ELEMENT_SCHEDULE.reduce(
    (acc, entry) => {
      acc[entry.levelId] = entry;
      return acc;
    },
    {} as Record<string, WorldElementScheduleEntry>
  );

export function isElementV2(value: string): value is ElementV2 {
  return V2_ELEMENT_SET.has(value);
}

export function migrateLegacyElement(id: string): LegacyElementMapping {
  if (isElementV2(id)) {
    return { element: id, corrupted: false };
  }
  const mapped = (LEGACY_ELEMENT_MIGRATION as Record<string, LegacyElementMapping | undefined>)[id];
  if (mapped) {
    return { element: mapped.element, corrupted: mapped.corrupted };
  }
  return { element: 'LIGHT', corrupted: false };
}

export function normalizeElementId(id: ElementType | LegacyElementType | string): ElementV2 {
  return migrateLegacyElement(id).element;
}

export function normalizeAllowedElements(
  rawElements: ReadonlyArray<ElementType | LegacyElementType | string> | undefined
): ElementV2[] {
  if (!rawElements || rawElements.length === 0) {
    return ['FIRE', 'WATER', 'EARTH', 'LIGHT'];
  }
  const unique: ElementV2[] = [];
  for (const raw of rawElements) {
    const mapped = migrateLegacyElement(raw);
    if (raw === 'BLOOD_SIGIL') {
      // BLOOD_SIGIL in v1 is no longer an element; corruption is governed by corruptedSpawnWeight
      continue;
    }
    if (!unique.includes(mapped.element)) {
      unique.push(mapped.element);
    }
  }
  return unique.length > 0 ? unique : ['FIRE', 'WATER', 'EARTH', 'LIGHT'];
}

export function getLevelElementSchedule(levelId: string): WorldElementScheduleEntry | null {
  return WORLD_SCHEDULE_BY_LEVEL_ID[levelId] ?? null;
}

export function getEffectiveLevelElements(
  levelId: string,
  fallback?: ReadonlyArray<ElementType | LegacyElementType>
): ElementV2[] {
  const scheduled = WORLD_SCHEDULE_BY_LEVEL_ID[levelId];
  if (scheduled && scheduled.allowedElements.length > 0) {
    return [...scheduled.allowedElements];
  }
  return normalizeAllowedElements(fallback);
}

export function getEffectiveCorruptedSpawnWeight(
  levelId: string,
  fallbackWeight?: number
): number {
  const scheduled = WORLD_SCHEDULE_BY_LEVEL_ID[levelId];
  if (scheduled) {
    return scheduled.corruptedSpawnWeight;
  }
  return Math.max(0, fallbackWeight ?? 0);
}

export function getEffectiveMovesLimit(levelId: string, fallbackMoves: number): number {
  const scheduled = WORLD_SCHEDULE_BY_LEVEL_ID[levelId];
  if (scheduled && scheduled.movesLimit > 0) {
    return scheduled.movesLimit;
  }
  return fallbackMoves;
}

export function getElementColorHex(element: ElementV2): string {
  return V2_ELEMENT_BY_ID[element]?.colorHex ?? '#F59E0B';
}

export function getElementName(element: ElementV2): LocalizedText {
  return V2_ELEMENT_BY_ID[element]?.name ?? { ar: element, en: element };
}
