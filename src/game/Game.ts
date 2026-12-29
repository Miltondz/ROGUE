// ============================================================
// ASHEN KINGDOMS — application controller.
// Coordinates independent systems and owns no Three.js objects.
// ============================================================
import { AWAKEN_PER_TURNS, BASE_VISION_RADIUS } from '../core/constants';
import { Emitter, EV } from '../core/events';
import { randomSeed } from '../core/rng';
import {
  AppMode,
  ArtifactId,
  ExpeditionResult,
  GameState,
  PointOfInterest,
  SaveData,
} from '../core/types';
import { artifactVisionBonus } from './Artifacts';
import { addAwakening, getPhase, PHASE_INFO, spawnWarden } from './Awakening';
import {
  attackNearest,
  castNearestMagic,
  defend,
  nearestEnemy,
  resolveEnemyPhase,
  updateEnemyIntents,
} from './Combat';
import { updateExploration } from './Exploration';
import {
  applyDeath,
  applyExtraction,
  calculateExtraction,
  type ExtractionPreview,
} from './Extraction';
import { markDiscovered, updateFog } from './Fog';
import { applyPoiChoice } from './Interactions';
import { inventoryArtifactIds, toggleArtifact as toggleInventoryArtifact } from './Inventory';
import { manhattan, tileAt } from './grid';
import { MovementController } from './Movement';
import { loadSave, saveGame, SaveStorage } from './Persistence';
import {
  applyUpgrade,
  Building,
  toggleEquipped,
  visionBonus,
} from './Settlement';
import { generateWorld } from './WorldGen';

export type Interaction =
  | { kind: 'poi'; poi: PointOfInterest }
  | { kind: 'extraction' };

export type { ExtractionPreview } from './Extraction';

export class Game {
  readonly events = new Emitter();
  state: GameState;
  save: SaveData;
  mode: AppMode = 'SETTLEMENT';
  result: ExpeditionResult | null = null;

  private storage?: SaveStorage;
  private uiBlocked = false;
  private movement: MovementController;
  private recentLog: string[] = [];

  constructor(storage?: SaveStorage) {
    this.storage = storage;
    this.save = loadSave(storage);
    this.state = generateWorld(randomSeed(), this.save.upgrades, this.save.equipped);
    this.movement = new MovementController({
      canAct: () => this.canAct(),
      getState: () => this.state,
      onMoved: (fromAuto) => this.handlePlayerMoved(fromAuto),
      shouldStopAtInteraction: () => this.currentPoi !== null,
      notify: (text) => this.toast(text),
    });
    this.preparePreview();
  }

  private preparePreview(): void {
    updateFog(this.state, this.visionRadius);
    updateEnemyIntents(this.state);
  }

  get visionRadius(): number {
    return BASE_VISION_RADIUS + visionBonus(this.save.upgrades) + artifactVisionBonus(this.state.player);
  }

  get phase() {
    return getPhase(this.state.awakening);
  }

  get currentPoi(): PointOfInterest | null {
    let best: PointOfInterest | null = null;
    let bestDistance = Infinity;
    for (const poi of this.state.pois) {
      const distance = manhattan(this.state.player, poi);
      if (distance <= 1 && distance < bestDistance) {
        best = poi;
        bestDistance = distance;
      }
    }
    return best;
  }

  getInteraction(): Interaction | null {
    if (this.mode !== 'EXPEDITION') return null;
    const poi = this.currentPoi;
    if (poi) return { kind: 'poi', poi };
    if (this.isAtSettlement()) return { kind: 'extraction' };
    return null;
  }

  isAtSettlement(): boolean {
    return this.state.player.x === this.state.expedition.startX &&
      this.state.player.y === this.state.expedition.startY;
  }

  canAct(): boolean {
    return this.mode === 'EXPEDITION' && !this.uiBlocked && this.state.player.hp > 0;
  }

  setUIBlocked(blocked: boolean): void {
    this.uiBlocked = blocked;
    if (blocked) this.cancelAutoMove();
  }

  private emitState(): void {
    this.events.emit(EV.STATE_CHANGED, this.state);
  }

  private toast(text: string, kind: 'info' | 'phase' | 'reward' = 'info'): void {
    this.events.emit(EV.TOAST, { text, kind });
  }

  private log(text: string): void {
    this.recentLog.push(text);
    if (this.recentLog.length > 5) this.recentLog.shift();
    this.events.emit(EV.COMBAT_LOG, text);
  }

  getRecentLog(): string[] {
    return this.recentLog.slice();
  }

  private handleCombatEvents(events: ReturnType<typeof resolveEnemyPhase>): void {
    for (const event of events) {
      switch (event.kind) {
        case 'log':
          this.log(event.text);
          break;
        case 'damage':
          this.events.emit(EV.DAMAGE, event);
          break;
        case 'heal':
          this.events.emit(EV.HEAL, event);
          break;
        case 'death':
          this.events.emit(EV.ENEMY_DIED, event);
          break;
      }
    }
  }

  private registerPoi(poi: PointOfInterest, notify = true): void {
    if (!this.save.discoveries.poiTypes.includes(poi.type)) {
      this.save.discoveries.poiTypes.push(poi.type);
    }
    poi.state = 'DISCOVERED';
    markDiscovered(this.state, poi.x, poi.y);
    this.state.expedition.discoveredPois = this.state.pois.filter((p) => p.state !== 'UNDISCOVERED').length;
    if (notify) {
      this.events.emit(EV.POI_DISCOVERED, poi);
      this.toast(`Discovered: ${poi.name}`, 'reward');
    }
    this.persist();
  }

  private archiveClue(clue: (typeof this.state.clues)[number]): void {
    const id = `${this.state.seed}:${clue.id}`;
    if (this.save.fieldNotes.some((note) => note.id === id)) return;
    this.save.fieldNotes.push({ ...clue, id, discovered: true });
    // Keep LocalStorage bounded even after many expeditions.
    if (this.save.fieldNotes.length > 100) this.save.fieldNotes.shift();
  }

  private applyExploration(
    update: ReturnType<typeof updateExploration>,
    notify = true,
  ): void {
    for (const tile of update.revealedTiles) {
      if (!this.save.discoveries.biomes.includes(tile.biome)) this.save.discoveries.biomes.push(tile.biome);
    }
    for (const clue of update.clues) {
      this.archiveClue(clue);
      if (!this.save.discoveries.clues.includes(clue.type)) this.save.discoveries.clues.push(clue.type);
      this.state.expedition.cluesFound += 1;
      if (notify) {
        this.events.emit(EV.CLUE_FOUND, clue);
        this.toast('New field note added.', 'reward');
      }
    }
    for (const poi of update.pois) this.registerPoi(poi, notify);
    for (const item of update.resources) {
      if (notify) this.toast(`Found ${item.name}.`, 'reward');
      this.events.emit(EV.RESOURCE_FOUND, item);
    }
    if (update.healed > 0) {
      this.events.emit(EV.HEAL, { x: this.state.player.x, y: this.state.player.y, amount: update.healed });
      if (notify) this.toast(`Moss Crown restores ${update.healed} HP.`, 'reward');
    }
    this.state.expedition.cluesFound = this.state.clues.filter((c) => c.discovered).length;
    this.state.expedition.discoveredPois = this.state.pois.filter((p) => p.state !== 'UNDISCOVERED').length;
    this.persist();
  }

  private persist(): void {
    saveGame(this.save, this.storage);
  }

  private applyAwakening(amount: number): void {
    const result = addAwakening(this.state.awakening, amount);
    this.state.awakening = result.value;
    this.events.emit(EV.AWAKENING_CHANGED, { value: result.value, phase: result.phase });
    if (result.changed) {
      const info = PHASE_INFO[result.phase];
      this.events.emit(EV.PHASE_CHANGED, info);
      this.toast(`${info.label} — ${info.blurb}`, 'phase');
    }
    if (this.state.awakening >= 24 && spawnWarden(this.state)) {
      this.toast('The Warden has entered the region. Run for the settlement.', 'phase');
    }
  }

  private recordEnemyKnowledge(): void {
    let changed = false;
    for (const enemy of this.state.enemies) {
      const tile = tileAt(this.state, enemy.x, enemy.y);
      if (tile?.visible && !this.save.discoveries.enemyTypes.includes(enemy.type)) {
        this.save.discoveries.enemyTypes.push(enemy.type);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  private afterPlayerAction(enteredTile = false): void {
    if (this.mode !== 'EXPEDITION') return;
    this.state.turn += 1;
    this.state.player.turnsOutside += 1;
    const update = updateExploration(this.state, this.visionRadius, enteredTile);
    this.applyExploration(update);
    this.recordEnemyKnowledge();
    this.emitState();
    if (this.state.player.hp <= 0) {
      this.die();
      return;
    }
    const events = resolveEnemyPhase(this.state, this.save.upgrades);
    this.handleCombatEvents(events);
    if (this.state.player.hp <= 0) {
      this.die();
      return;
    }
    if (this.state.player.turnsOutside % AWAKEN_PER_TURNS === 0) this.applyAwakening(1);
    updateEnemyIntents(this.state);
    this.emitState();
  }

  private handlePlayerMoved(fromAuto: boolean): void {
    this.events.emit(EV.PLAYER_MOVED, {
      x: this.state.player.x,
      y: this.state.player.y,
      fromAuto,
    });
    this.afterPlayerAction(true);
  }

  movePlayer(dx: number, dy: number): boolean {
    return this.movement.movePlayer(dx, dy);
  }

  cancelAutoMove(): void {
    this.movement.cancel();
  }

  /** Click-to-move along a BFS path, one grid step at a time. */
  moveTo(x: number, y: number): boolean {
    return this.movement.moveTo(x, y);
  }

  attack(): boolean {
    if (!this.canAct()) return false;
    this.cancelAutoMove();
    const result = attackNearest(this.state);
    this.handleCombatEvents(result.events);
    if (!result.valid) {
      this.log(result.events[0]?.kind === 'log' ? result.events[0].text : 'No target.');
      return false;
    }
    this.afterPlayerAction(false);
    return true;
  }

  magic(): boolean {
    if (!this.canAct()) return false;
    this.cancelAutoMove();
    const result = castNearestMagic(this.state);
    this.handleCombatEvents(result.events);
    if (!result.valid) {
      this.log(result.events[0]?.kind === 'log' ? result.events[0].text : 'No target.');
      return false;
    }
    this.afterPlayerAction(false);
    return true;
  }

  defend(): boolean {
    if (!this.canAct()) return false;
    this.cancelAutoMove();
    const result = defend(this.state);
    this.handleCombatEvents(result.events);
    this.afterPlayerAction(false);
    return result.valid;
  }

  startExpedition(seed = randomSeed()): GameState {
    this.cancelAutoMove();
    this.state = generateWorld(seed, this.save.upgrades, this.save.equipped);
    this.save.seed = seed;
    this.recentLog = [];
    this.mode = 'EXPEDITION';
    this.result = null;
    this.uiBlocked = false;
    const update = updateExploration(this.state, this.visionRadius, false);
    this.applyExploration(update);
    updateEnemyIntents(this.state);
    this.recordEnemyKnowledge();
    this.events.emit(EV.MODE_CHANGED, this.mode);
    this.emitState();
    this.toast(this.state.expedition.contract, 'info');
    return this.state;
  }

  returnToSettlement(): void {
    this.cancelAutoMove();
    this.mode = 'SETTLEMENT';
    this.result = null;
    this.uiBlocked = false;
    this.state = generateWorld(randomSeed(), this.save.upgrades, this.save.equipped);
    this.preparePreview();
    this.events.emit(EV.MODE_CHANGED, this.mode);
    this.emitState();
  }

  getExtractionPreview(): ExtractionPreview {
    return calculateExtraction(this.state);
  }

  extract(): boolean {
    if (this.mode !== 'EXPEDITION' || !this.isAtSettlement() || this.state.player.hp <= 0) return false;
    this.cancelAutoMove();
    this.result = applyExtraction(this.state, this.save);
    this.mode = 'RESULT';
    this.persist();
    this.events.emit(EV.EXPEDITION_END, this.result);
    this.events.emit(EV.MODE_CHANGED, this.mode);
    this.emitState();
    return true;
  }

  private die(): void {
    if (this.mode === 'RESULT') return;
    this.cancelAutoMove();
    this.result = applyDeath(this.state, this.save);
    this.mode = 'RESULT';
    this.persist();
    this.events.emit(EV.EXPEDITION_END, this.result);
    this.events.emit(EV.MODE_CHANGED, this.mode);
    this.emitState();
  }

  private revealPoisAround(radius: number): void {
    for (const poi of this.state.pois) {
      if (poi.state === 'UNDISCOVERED' && manhattan(this.state.player, poi) <= radius) {
        this.registerPoi(poi);
      }
    }
  }

  /** Apply a POI choice. The UI closes its modal before calling this method. */
  resolvePoiChoice(poiId: string, choice: string): boolean {
    if (this.mode !== 'EXPEDITION') return false;
    const poi = this.state.pois.find((p) => p.id === poiId);
    if (!poi || poi.resolved) return false;
    this.cancelAutoMove();
    const result = applyPoiChoice(this.state, poi, choice, this.save.upgrades);
    if (!result.valid) return false;
    if (result.leave) return true;

    for (const item of result.resourceItems) this.events.emit(EV.RESOURCE_FOUND, item);
    if (result.artifactItem) {
      this.events.emit(EV.ARTIFACT_GAINED, result.artifactItem);
      this.toast(`Artifact found: ${result.artifactItem.name}`, 'reward');
    }
    if (result.playerDamage > 0) {
      this.events.emit(EV.DAMAGE, {
        x: this.state.player.x,
        y: this.state.player.y,
        amount: result.playerDamage,
        target: 'player',
      });
    }
    if (result.resolve) {
      poi.resolved = true;
      poi.state = 'RESOLVED';
      this.events.emit(EV.POI_RESOLVED, poi);
    }
    if (result.engageDen) {
      const enemy = this.state.enemies.find((e) => e.guardingDen === poi.id);
      if (enemy) {
        enemy.state = 'ENGAGED';
        updateEnemyIntents(this.state);
      }
    }
    if (result.revealPois) this.revealPoisAround(result.revealRadius);
    if (result.message) this.toast(result.message, result.messageKind);
    if (result.awakening > 0) this.applyAwakening(result.awakening);
    this.afterPlayerAction(false);
    this.emitState();
    return true;
  }

  getInventoryArtifactIds(): ArtifactId[] {
    return inventoryArtifactIds(this.state);
  }

  /** Equip/unequip an artifact during an expedition without losing the run. */
  toggleArtifact(id: ArtifactId): boolean {
    if (this.mode !== 'EXPEDITION') return false;
    const ok = toggleInventoryArtifact(this.state, id, this.save.upgrades);
    if (!ok) this.toast('Unequip an artifact first.', 'info');
    else this.emitState();
    return ok;
  }

  upgrade(building: Building): boolean {
    if (this.mode !== 'SETTLEMENT') return false;
    const ok = applyUpgrade(this.save, building);
    if (ok) {
      this.persist();
      this.toast(`${building.toUpperCase()} improved.`, 'reward');
      this.emitState();
    }
    return ok;
  }

  equipArtifact(id: ArtifactId): boolean {
    if (this.mode !== 'SETTLEMENT') return false;
    const ok = toggleEquipped(this.save, id);
    if (ok) {
      this.persist();
      this.emitState();
    } else {
      this.toast('Unequip one first or unlock this artifact.', 'info');
    }
    return ok;
  }

  getFieldNotes() {
    const notes = new Map(this.save.fieldNotes.map((note) => [note.id, note]));
    for (const clue of this.state.clues) {
      if (!clue.discovered) continue;
      const id = `${this.state.seed}:${clue.id}`;
      if (!notes.has(id)) notes.set(id, { ...clue, id });
    }
    return Array.from(notes.values());
  }

  getNearbyEnemy() {
    return nearestEnemy(this.state, Infinity);
  }

  destroy(): void {
    this.cancelAutoMove();
    this.events.clear();
  }
}
