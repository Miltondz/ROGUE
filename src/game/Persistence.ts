// ============================================================
// LocalStorage persistence with defensive validation.
// Active expedition state is intentionally not persisted; permanent
// knowledge and settlement progress are always saved.
// ============================================================
import {
  ArtifactId,
  Biome,
  Clue,
  ClueType,
  EnemyType,
  POIType,
  SaveData,
  SettlementUpgrades,
} from '../core/types';
import { SAVE_KEY } from '../core/constants';
import { createDefaultSave } from './Settlement';
import { ALL_ARTIFACT_IDS } from './Artifacts';

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function nonNegative(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
}

function level(value: unknown): number {
  return Math.min(3, nonNegative(value));
}

function validValues<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((v): v is T => typeof v === 'string' && allowed.includes(v as T))));
}

function validFieldNotes(value: unknown): Clue[] {
  if (!Array.isArray(value)) return [];
  const notes: Clue[] = [];
  for (const entry of value.slice(0, 100)) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Partial<Clue>;
    if (typeof raw.id !== 'string' || typeof raw.text !== 'string' ||
      !Object.values(ClueType).includes(raw.type as ClueType)) continue;
    notes.push({
      id: raw.id.slice(0, 80),
      type: raw.type as ClueType,
      x: nonNegative(raw.x),
      y: nonNegative(raw.y),
      text: raw.text.slice(0, 240),
      discovered: true,
      pointsToPoi: typeof raw.pointsToPoi === 'string' ? raw.pointsToPoi : undefined,
    });
  }
  return notes;
}

/** Returns a complete, safe save object or the default save. */
export function validateSave(input: unknown): SaveData {
  const fallback = createDefaultSave();
  if (!input || typeof input !== 'object') return fallback;
  const raw = input as Partial<SaveData>;
  const rawUpgrades: Partial<SettlementUpgrades> = raw.upgrades && typeof raw.upgrades === 'object' ? raw.upgrades : {};
  const rawDiscoveries: Partial<SaveData['discoveries']> = raw.discoveries && typeof raw.discoveries === 'object' ? raw.discoveries : {};
  const unlocked = validValues(raw.unlockedArtifacts, ALL_ARTIFACT_IDS);
  const equipped = validValues(raw.equipped, ALL_ARTIFACT_IDS)
    .filter((id) => unlocked.includes(id))
    .slice(0, 3);
  return {
    version: 1,
    seed: Math.max(1, nonNegative(raw.seed, 1)),
    ash: nonNegative(raw.ash),
    upgrades: {
      cartographer: level(rawUpgrades.cartographer),
      forge: level(rawUpgrades.forge),
      shrine: level(rawUpgrades.shrine),
    },
    unlockedArtifacts: unlocked,
    equipped,
    discoveries: {
      poiTypes: validValues(rawDiscoveries.poiTypes, Object.values(POIType)),
      enemyTypes: validValues(rawDiscoveries.enemyTypes, Object.values(EnemyType)),
      clues: validValues(rawDiscoveries.clues, Object.values(ClueType)),
      biomes: validValues(rawDiscoveries.biomes, Object.values(Biome)),
      artifacts: validValues(rawDiscoveries.artifacts, ALL_ARTIFACT_IDS),
    },
    expeditionsCompleted: nonNegative(raw.expeditionsCompleted),
    totalAshEarned: nonNegative(raw.totalAshEarned),
    fragments: nonNegative(raw.fragments),
    fieldNotes: validFieldNotes(raw.fieldNotes),
  };
}

export function loadSave(storage?: SaveStorage): SaveData {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return createDefaultSave();
  try {
    const raw = store.getItem(SAVE_KEY);
    if (!raw) return createDefaultSave();
    return validateSave(JSON.parse(raw));
  } catch {
    return createDefaultSave();
  }
}

export function saveGame(save: SaveData, storage?: SaveStorage): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return false;
  try {
    store.setItem(SAVE_KEY, JSON.stringify(validateSave(save)));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(storage?: SaveStorage): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store || typeof (store as SaveStorage & { removeItem?: unknown }).removeItem !== 'function') return false;
  try {
    (store as SaveStorage & { removeItem(key: string): void }).removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function artifactName(id: ArtifactId): string {
  return id.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
