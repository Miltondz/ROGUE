// ============================================================
// Artifact definitions & mechanical effects.
// Effects are REAL rules, not just descriptions.
// ============================================================
import { ArtifactId, ArtifactRarity, Player, Tile, PointOfInterest, Terrain } from '../core/types';

export interface ArtifactDef {
  id: ArtifactId;
  name: string;
  rarity: ArtifactRarity;
  glyph: string; // small symbol for the inventory slot
  description: string;
  // stat contributions when equipped
  contribution: {
    attack?: number;
    maxHp?: number;
    maxMana?: number;
    magic?: number;
    vision?: number;
  };
}

export const ARTIFACTS: Record<ArtifactId, ArtifactDef> = {
  [ArtifactId.HollowLantern]: {
    id: ArtifactId.HollowLantern,
    name: 'Hollow Lantern',
    rarity: ArtifactRarity.Common,
    glyph: '☉',
    description:
      'A cold light that reveals what should stay hidden. Reveals points of interest at REVEALED range and widens your vision by 1.',
    contribution: { vision: 1 },
  },
  [ArtifactId.MossCrown]: {
    id: ArtifactId.MossCrown,
    name: 'Moss Crown',
    rarity: ArtifactRarity.Common,
    glyph: '❧',
    description: 'Woven from old forest. Restores 1 health whenever you step into a forest tile.',
    contribution: {},
  },
  [ArtifactId.CrownOfAsh]: {
    id: ArtifactId.CrownOfAsh,
    name: 'Crown of Ash',
    rarity: ArtifactRarity.Rare,
    glyph: '♛',
    description:
      'Power bought with fragility. +3 Attack but -6 Maximum Health. A dangerous trade.',
    contribution: { attack: 3, maxHp: -6 },
  },
  [ArtifactId.BlindCompass]: {
    id: ArtifactId.BlindCompass,
    name: 'Blind Compass',
    rarity: ArtifactRarity.Rare,
    glyph: '✛',
    description:
      'It always points to the nearest unrevealed mystery. Shows the direction (not the danger) of the closest point of interest.',
    contribution: {},
  },
  [ArtifactId.BoneHeart]: {
    id: ArtifactId.BoneHeart,
    name: 'Bone Heart',
    rarity: ArtifactRarity.Legendary,
    glyph: '✚',
    description: 'Beats for the slain. Restores 3 health each time you defeat an enemy.',
    contribution: {},
  },
};

export function hasArtifact(player: Player, id: ArtifactId): boolean {
  return player.artifacts.includes(id);
}

export function artifactVisionBonus(player: Player): number {
  let bonus = 0;
  for (const id of player.artifacts) bonus += ARTIFACTS[id].contribution.vision ?? 0;
  return bonus;
}

/** Recompute derived combat stats from a base + equipped artifacts. */
export function recomputeStats(
  player: Player,
  base: { maxHp: number; attack: number; magic: number; maxMana: number },
): void {
  let maxHp = base.maxHp;
  let attack = base.attack;
  let magic = base.magic;
  let maxMana = base.maxMana;
  for (const id of player.artifacts) {
    const c = ARTIFACTS[id].contribution;
    maxHp += c.maxHp ?? 0;
    attack += c.attack ?? 0;
    magic += c.magic ?? 0;
    maxMana += c.maxMana ?? 0;
  }
  const hpLoss = player.maxHp - maxHp; // negative if maxHp dropped
  player.maxHp = Math.max(1, maxHp);
  player.attack = Math.max(1, attack);
  player.magic = Math.max(0, magic);
  player.maxMana = Math.max(0, maxMana);
  player.hp = Math.max(1, Math.min(player.maxHp, player.hp - Math.max(0, hpLoss)));
  player.mana = Math.min(player.maxMana, player.mana);
}

/** Hook: called when the player enters a tile. Returns heal amount (0 if none). */
export function onEnterTile(player: Player, tile: Tile): number {
  if (hasArtifact(player, ArtifactId.MossCrown) && tile.terrain === Terrain.Forest) {
    if (player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + 1);
      return 1;
    }
  }
  return 0;
}

/** Hook: called when an enemy is defeated. Returns heal amount. */
export function onEnemyDefeated(player: Player): number {
  if (hasArtifact(player, ArtifactId.BoneHeart)) {
    if (player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + 3);
      return 3;
    }
  }
  return 0;
}

/** Blind Compass: find nearest unresolved POI (or null). */
export function compassTarget(
  player: Player,
  pois: PointOfInterest[],
): PointOfInterest | null {
  if (!hasArtifact(player, ArtifactId.BlindCompass)) return null;
  let best: PointOfInterest | null = null;
  let bestD = Infinity;
  for (const p of pois) {
    if (p.resolved) continue;
    const d = Math.abs(p.x - player.x) + Math.abs(p.y - player.y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Hollow Lantern: POIs are shown at REVEALED instead of only DISCOVERED. */
export function revealsPoiEarly(player: Player): boolean {
  return hasArtifact(player, ArtifactId.HollowLantern);
}

export const ALL_ARTIFACT_IDS: ArtifactId[] = [
  ArtifactId.HollowLantern,
  ArtifactId.MossCrown,
  ArtifactId.CrownOfAsh,
  ArtifactId.BlindCompass,
  ArtifactId.BoneHeart,
];
