import { describe, expect, it } from 'vitest';
import { Game } from '../src/game/Game';
import { updateEnemyIntents } from '../src/game/Combat';
import { tileAt } from '../src/game/grid';
import { ArtifactId, POIType, Terrain } from '../src/core/types';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, value); }
}

describe('permanent systems', () => {
  it('upgrades cost Ash and change the next expedition stats', () => {
    const game = new Game(new MemoryStorage());
    game.save.ash = 100;
    expect(game.upgrade('forge')).toBe(true);
    expect(game.save.upgrades.forge).toBe(1);
    expect(game.save.ash).toBe(94);
    game.startExpedition(42);
    expect(game.state.player.maxHp).toBe(22);
  });

  it('tower artifacts are equipped and secured by extraction', () => {
    const game = new Game(new MemoryStorage());
    game.startExpedition(42);
    const tower = game.state.pois.find((p) => p.type === POIType.ForgottenTower)!;
    const artifact = tower.rewardArtifact!;
    game.state.enemies = [];
    game.state.player.x = tower.x;
    game.state.player.y = tower.y;
    expect(game.resolvePoiChoice(tower.id, 'search')).toBe(true);
    expect(game.state.player.artifacts).toContain(artifact);
    game.state.player.x = game.state.expedition.startX;
    game.state.player.y = game.state.expedition.startY;
    expect(game.extract()).toBe(true);
    expect(game.save.unlockedArtifacts).toContain(artifact);
  });

  it('archives field notes across expeditions and reloads', () => {
    const storage = new MemoryStorage();
    const game = new Game(storage);
    game.startExpedition(314159);
    const clue = game.state.clues[0];
    const neighbor = [
      { x: clue.x + 1, y: clue.y }, { x: clue.x - 1, y: clue.y },
      { x: clue.x, y: clue.y + 1 }, { x: clue.x, y: clue.y - 1 },
    ].find((p) => tileAt(game.state, p.x, p.y)?.terrain !== Terrain.Mountain)!;
    game.state.enemies = [];
    game.state.player.x = neighbor.x;
    game.state.player.y = neighbor.y;
    expect(game.movePlayer(clue.x - neighbor.x, clue.y - neighbor.y)).toBe(true);
    expect(clue.discovered).toBe(true);
    const permanentId = `${game.state.seed}:${clue.id}`;
    expect(game.save.fieldNotes.some((note) => note.id === permanentId)).toBe(true);
    game.returnToSettlement();
    expect(game.getFieldNotes().some((note) => note.id === permanentId)).toBe(true);
    const reloaded = new Game(storage);
    expect(reloaded.getFieldNotes().some((note) => note.id === permanentId)).toBe(true);
  });

  it('death loses new loot but preserves earlier unlocks', () => {
    const game = new Game(new MemoryStorage());
    game.startExpedition(42);
    game.save.unlockedArtifacts = [ArtifactId.HollowLantern];
    game.state.player.artifacts = [];
    game.state.player.inventory.push({
      id: 'test-loot', kind: 'ARTIFACT', name: 'Bone Heart', artifactId: ArtifactId.BoneHeart,
    });
    const enemy = game.state.enemies[0];
    game.state.enemies = [enemy];
    enemy.hp = 99;
    enemy.maxHp = 99;
    enemy.state = 'HUNTING';
    const adjacent = [
      { x: enemy.x + 1, y: enemy.y }, { x: enemy.x - 1, y: enemy.y },
      { x: enemy.x, y: enemy.y + 1 }, { x: enemy.x, y: enemy.y - 1 },
    ].find((p) => tileAt(game.state, p.x, p.y)?.terrain !== Terrain.Mountain)!;
    game.state.player.x = adjacent.x;
    game.state.player.y = adjacent.y;
    game.state.player.hp = 1;
    updateEnemyIntents(game.state);
    expect(game.attack()).toBe(true);
    expect(game.mode).toBe('RESULT');
    expect(game.result?.success).toBe(false);
    expect(game.result?.artifactsLost).toContain(ArtifactId.BoneHeart);
    expect(game.save.unlockedArtifacts).toEqual([ArtifactId.HollowLantern]);
  });
});
