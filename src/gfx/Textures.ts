// ============================================================
// Procedural pixel-art textures. Everything is drawn locally on
// small canvases and sampled with NearestFilter; no image assets.
// ============================================================
import * as THREE from 'three';
import { PALETTE } from '../core/constants';
import {
  ClueType,
  EnemyType,
  FogState,
  POIType,
  ResourceType,
  Terrain,
} from '../core/types';

const C = PALETTE;
const textureCache = new Map<string, THREE.CanvasTexture>();

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasTexture(key: string, size: number, draw: (ctx: CanvasRenderingContext2D, random: () => number) => void): THREE.CanvasTexture {
  const cached = textureCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  ctx.imageSmoothingEnabled = false;
  draw(ctx, rng(hash(key)));
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  textureCache.set(key, texture);
  return texture;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function pixel(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  rect(ctx, x, y, 1, 1, color);
}

export function tileTexture(terrain: Terrain, fog: FogState, variant: number, corruption = 0): THREE.CanvasTexture {
  const key = `tile:${terrain}:${fog}:${variant}:${corruption}`;
  return canvasTexture(key, 16, (ctx, random) => {
    if (fog === FogState.Unknown) {
      rect(ctx, 0, 0, 16, 16, C.obsidian);
      for (let i = 0; i < 9; i++) {
        if (random() < 0.32) pixel(ctx, Math.floor(random() * 16), Math.floor(random() * 16), C.deepMoss);
      }
      return;
    }

    const revealed = fog === FogState.Revealed;
    const base = revealed ? C.deepMoss : terrain === Terrain.Road || terrain === Terrain.Settlement ? C.dust : C.deepMoss;
    rect(ctx, 0, 0, 16, 16, base);

    if (revealed) {
      // Terrain is legible as a silhouette, but contents stay subdued.
      const marks = terrain === Terrain.Mountain ? 12 : terrain === Terrain.Road ? 5 : 8;
      for (let i = 0; i < marks; i++) {
        const color = terrain === Terrain.Road ? C.dust : C.olive;
        pixel(ctx, Math.floor(random() * 16), Math.floor(random() * 16), color);
      }
      if (terrain === Terrain.Mountain) {
        rect(ctx, 3 + variant, 4, 7, 5, C.olive);
        rect(ctx, 5 + variant, 3, 4, 2, C.dust);
      }
      return;
    }

    switch (terrain) {
      case Terrain.Forest: {
        for (let i = 0; i < 22; i++) pixel(ctx, Math.floor(random() * 16), Math.floor(random() * 16), C.olive);
        for (let i = 0; i < 3; i++) {
          const x = 2 + Math.floor(random() * 11);
          const y = 2 + Math.floor(random() * 11);
          rect(ctx, x, y, 3, 2, C.olive);
          pixel(ctx, x + 1, y + 2, C.deepMoss);
          if (random() < 0.25) pixel(ctx, x + 2, y, C.dust);
        }
        break;
      }
      case Terrain.Mountain: {
        rect(ctx, 0, 0, 16, 16, C.obsidian);
        rect(ctx, 2, 5, 12, 8, C.deepMoss);
        rect(ctx, 4, 2 + variant % 3, 8, 10, C.olive);
        rect(ctx, 6, 1 + variant % 3, 5, 4, C.dust);
        rect(ctx, 3, 11, 10, 2, C.deepMoss);
        pixel(ctx, 11, 4, C.bone);
        break;
      }
      case Terrain.Swamp: {
        for (let i = 0; i < 15; i++) {
          const x = Math.floor(random() * 14);
          const y = Math.floor(random() * 16);
          rect(ctx, x, y, 2 + Math.floor(random() * 3), 1, random() < 0.7 ? C.olive : C.dust);
        }
        rect(ctx, 3, 4, 2, 5, C.olive);
        rect(ctx, 11, 9, 2, 4, C.olive);
        break;
      }
      case Terrain.Road: {
        rect(ctx, 0, 0, 16, 16, C.dust);
        for (let i = 0; i < 12; i++) pixel(ctx, Math.floor(random() * 16), Math.floor(random() * 16), random() < 0.5 ? C.bone : C.olive);
        rect(ctx, 0, 0, 1, 16, C.deepMoss);
        rect(ctx, 15, 0, 1, 16, C.deepMoss);
        break;
      }
      case Terrain.Settlement: {
        rect(ctx, 0, 0, 16, 16, C.dust);
        rect(ctx, 2, 3, 12, 10, C.bone);
        rect(ctx, 4, 5, 8, 7, C.rust);
        rect(ctx, 6, 8, 4, 4, C.obsidian);
        rect(ctx, 1, 13, 14, 2, C.deepMoss);
        break;
      }
    }
    if (corruption > 0) {
      const count = corruption >= 1 ? 14 : 6;
      for (let i = 0; i < count; i++) {
        if (random() < corruption) pixel(ctx, Math.floor(random() * 16), Math.floor(random() * 16), C.rust);
      }
    }
  });
}

export type SpriteKind =
  | 'player'
  | POIType
  | ClueType
  | EnemyType
  | `resource-${ResourceType}`;

export function spriteTexture(kind: SpriteKind): THREE.CanvasTexture {
  return canvasTexture(`sprite:${kind}`, 16, (ctx) => {
    ctx.clearRect(0, 0, 16, 16);
    switch (kind) {
      case 'player':
        rect(ctx, 5, 2, 6, 2, C.dust);
        rect(ctx, 4, 4, 8, 1, C.bone);
        rect(ctx, 6, 5, 4, 3, C.bone);
        rect(ctx, 5, 8, 6, 5, C.olive);
        rect(ctx, 4, 9, 2, 4, C.deepMoss);
        rect(ctx, 10, 9, 2, 4, C.deepMoss);
        rect(ctx, 5, 7, 6, 1, C.rust);
        pixel(ctx, 7, 6, C.obsidian);
        pixel(ctx, 9, 6, C.obsidian);
        break;
      case POIType.AbandonedCamp:
        rect(ctx, 3, 7, 10, 2, C.rust);
        rect(ctx, 5, 5, 6, 2, C.rust);
        rect(ctx, 7, 3, 2, 2, C.dust);
        rect(ctx, 2, 11, 12, 2, C.deepMoss);
        rect(ctx, 11, 9, 2, 2, C.bone);
        pixel(ctx, 4, 10, C.dust);
        break;
      case POIType.AncientShrine:
        rect(ctx, 3, 4, 2, 9, C.bone);
        rect(ctx, 11, 4, 2, 9, C.bone);
        rect(ctx, 5, 6, 6, 5, C.olive);
        rect(ctx, 6, 7, 4, 3, C.dust);
        rect(ctx, 2, 13, 12, 2, C.rust);
        pixel(ctx, 8, 2, C.bone);
        break;
      case POIType.MonsterDen:
        rect(ctx, 2, 5, 12, 9, C.deepMoss);
        rect(ctx, 4, 3, 8, 3, C.rust);
        rect(ctx, 5, 7, 6, 7, C.obsidian);
        rect(ctx, 3, 12, 3, 1, C.bone);
        rect(ctx, 10, 12, 3, 1, C.bone);
        pixel(ctx, 7, 5, C.bone);
        pixel(ctx, 9, 5, C.bone);
        break;
      case POIType.ForgottenTower:
        rect(ctx, 5, 2, 6, 12, C.dust);
        rect(ctx, 4, 1, 8, 2, C.bone);
        rect(ctx, 6, 5, 4, 3, C.obsidian);
        rect(ctx, 7, 10, 3, 4, C.rust);
        rect(ctx, 3, 13, 10, 2, C.deepMoss);
        pixel(ctx, 11, 4, C.bone);
        break;
      case POIType.AncientTemple:
        rect(ctx, 2, 5, 12, 9, C.bone);
        rect(ctx, 4, 2, 8, 3, C.dust);
        rect(ctx, 6, 7, 4, 7, C.obsidian);
        rect(ctx, 7, 8, 2, 5, C.rust);
        rect(ctx, 1, 13, 14, 2, C.deepMoss);
        pixel(ctx, 4, 4, C.olive);
        pixel(ctx, 11, 4, C.olive);
        break;
      case ClueType.Smoke:
        rect(ctx, 7, 10, 3, 3, C.deepMoss);
        rect(ctx, 5, 7, 3, 3, C.dust);
        rect(ctx, 9, 4, 3, 3, C.dust);
        rect(ctx, 6, 1, 2, 3, C.bone);
        pixel(ctx, 11, 8, C.dust);
        break;
      case ClueType.BirdCircles:
        rect(ctx, 2, 5, 3, 1, C.bone);
        rect(ctx, 5, 4, 2, 1, C.bone);
        rect(ctx, 9, 8, 3, 1, C.bone);
        rect(ctx, 12, 7, 2, 1, C.bone);
        rect(ctx, 6, 11, 2, 1, C.dust);
        pixel(ctx, 8, 6, C.rust);
        break;
      case ClueType.StrangeLight:
        rect(ctx, 7, 2, 2, 12, C.bone);
        rect(ctx, 2, 7, 12, 2, C.bone);
        rect(ctx, 5, 5, 6, 6, C.dust);
        rect(ctx, 7, 7, 2, 2, C.rust);
        pixel(ctx, 3, 3, C.olive);
        pixel(ctx, 12, 12, C.olive);
        break;
      case ClueType.BrokenTrees:
        rect(ctx, 4, 3, 2, 11, C.rust);
        rect(ctx, 2, 5, 4, 2, C.olive);
        rect(ctx, 9, 6, 2, 8, C.rust);
        rect(ctx, 8, 4, 5, 2, C.olive);
        rect(ctx, 2, 13, 12, 1, C.deepMoss);
        pixel(ctx, 12, 11, C.bone);
        break;
      case EnemyType.BoneStalker:
        rect(ctx, 3, 6, 9, 5, C.bone);
        rect(ctx, 10, 4, 4, 4, C.dust);
        rect(ctx, 2, 10, 3, 3, C.rust);
        rect(ctx, 7, 10, 3, 3, C.rust);
        rect(ctx, 12, 7, 2, 2, C.obsidian);
        pixel(ctx, 12, 5, C.rust);
        break;
      case EnemyType.Wraith:
        rect(ctx, 5, 2, 6, 8, C.olive);
        rect(ctx, 4, 5, 8, 5, C.deepMoss);
        rect(ctx, 6, 4, 2, 2, C.bone);
        rect(ctx, 9, 4, 2, 2, C.bone);
        rect(ctx, 5, 10, 2, 4, C.olive);
        rect(ctx, 9, 10, 2, 4, C.olive);
        pixel(ctx, 7, 8, C.rust);
        break;
      case EnemyType.Cultist:
        rect(ctx, 4, 3, 8, 9, C.rust);
        rect(ctx, 6, 5, 4, 4, C.obsidian);
        rect(ctx, 7, 6, 2, 2, C.bone);
        rect(ctx, 3, 11, 10, 3, C.deepMoss);
        rect(ctx, 12, 7, 2, 6, C.dust);
        break;
      case EnemyType.Warden:
        rect(ctx, 3, 2, 10, 11, C.rust);
        rect(ctx, 5, 4, 6, 5, C.obsidian);
        rect(ctx, 6, 5, 2, 2, C.bone);
        rect(ctx, 9, 5, 2, 2, C.bone);
        rect(ctx, 1, 6, 3, 7, C.dust);
        rect(ctx, 12, 6, 3, 7, C.dust);
        rect(ctx, 4, 13, 3, 2, C.bone);
        rect(ctx, 9, 13, 3, 2, C.bone);
        break;
      case 'resource-HERB':
        rect(ctx, 7, 5, 2, 8, C.olive);
        rect(ctx, 3, 4, 5, 3, C.olive);
        rect(ctx, 9, 7, 4, 3, C.olive);
        pixel(ctx, 7, 3, C.dust);
        break;
      case 'resource-ORE':
        rect(ctx, 4, 6, 8, 7, C.dust);
        rect(ctx, 6, 3, 5, 4, C.bone);
        pixel(ctx, 5, 8, C.deepMoss);
        pixel(ctx, 10, 10, C.rust);
        break;
      case 'resource-RELIC':
        rect(ctx, 5, 3, 6, 10, C.bone);
        rect(ctx, 7, 5, 2, 6, C.rust);
        rect(ctx, 3, 6, 2, 4, C.dust);
        rect(ctx, 11, 6, 2, 4, C.dust);
        break;
    }
  });
}

export type IntentAction = 'MOVE' | 'ATTACK' | 'RANGED' | 'CHARGE';

export function intentTexture(action: IntentAction): THREE.CanvasTexture {
  return canvasTexture(`intent:${action}`, 8, (ctx) => {
    ctx.clearRect(0, 0, 8, 8);
    const color = action === 'MOVE' ? C.olive : action === 'RANGED' ? C.dust : C.rust;
    rect(ctx, 0, 0, 8, 1, C.obsidian);
    rect(ctx, 0, 7, 8, 1, C.obsidian);
    rect(ctx, 0, 0, 1, 8, C.obsidian);
    rect(ctx, 7, 0, 1, 8, C.obsidian);
    if (action === 'ATTACK') {
      rect(ctx, 3, 1, 2, 4, color);
      rect(ctx, 3, 6, 2, 1, color);
    } else if (action === 'RANGED') {
      rect(ctx, 1, 3, 5, 1, color);
      rect(ctx, 4, 2, 2, 1, color);
      rect(ctx, 4, 4, 2, 1, color);
    } else if (action === 'CHARGE') {
      rect(ctx, 1, 2, 2, 1, color);
      rect(ctx, 3, 3, 2, 1, color);
      rect(ctx, 5, 4, 2, 1, color);
      rect(ctx, 3, 5, 2, 1, color);
      rect(ctx, 1, 6, 2, 1, color);
    } else {
      rect(ctx, 2, 3, 4, 2, color);
      rect(ctx, 4, 1, 2, 2, color);
      rect(ctx, 4, 5, 2, 2, color);
    }
  });
}

export function disposeProceduralTextures(): void {
  for (const texture of textureCache.values()) texture.dispose();
  textureCache.clear();
}
