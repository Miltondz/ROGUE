// ============================================================
// Three.js presentation layer. It observes GameState and never
// mutates game rules or turn order.
// ============================================================
import * as THREE from 'three';
import { PALETTE, VIEW_SIZE } from '../core/constants';
import { EV } from '../core/events';
import {
  EnemyType,
  FogState,
  GameState,
  Terrain,
} from '../core/types';
import { Game } from '../game/Game';
import { tileAt } from '../game/grid';
import {
  disposeProceduralTextures,
  intentTexture,
  IntentAction,
  spriteTexture,
  SpriteKind,
  tileTexture,
} from './Textures';

const INTERNAL_W = 384;
const INTERNAL_H = 216;

interface FloatPayload {
  x: number;
  y: number;
  amount: number;
  target?: 'player' | 'enemy';
}

export class GameRenderer {
  private game: Game;
  private canvas: HTMLCanvasElement;
  private onSelectTile: (x: number, y: number) => void;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private terrainGroup = new THREE.Group();
  private objectGroup = new THREE.Group();
  private characterGroup = new THREE.Group();
  private effectGroup = new THREE.Group();
  private tileGeometry = new THREE.PlaneGeometry(1, 1);
  private spriteGeometry = new THREE.PlaneGeometry(1, 1);
  private tileMeshes: THREE.Mesh[] = [];
  private tileMaterials = new Map<string, THREE.MeshBasicMaterial>();
  private spriteMaterials = new Map<string, THREE.MeshBasicMaterial>();
  private playerMesh: THREE.Mesh | null = null;
  private enemyMeshes = new Map<string, THREE.Mesh>();
  private stateRef: GameState | null = null;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private frame = 0;
  private lastTime = 0;
  private destroyed = false;
  private disposers: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, game: Game, onSelectTile: (x: number, y: number) => void) {
    this.canvas = canvas;
    this.game = game;
    this.onSelectTile = onSelectTile;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(INTERNAL_W, INTERNAL_H, false);
    this.renderer.setClearColor(new THREE.Color(PALETTE.obsidian), 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(PALETTE.obsidian);
    this.tileGeometry.rotateX(-Math.PI / 2);
    this.spriteGeometry.rotateX(-Math.PI / 2);
    this.scene.add(this.terrainGroup, this.objectGroup, this.characterGroup, this.effectGroup);

    const aspect = INTERNAL_W / INTERNAL_H;
    this.camera = new THREE.OrthographicCamera(
      -VIEW_SIZE * aspect / 2,
      VIEW_SIZE * aspect / 2,
      VIEW_SIZE / 2,
      -VIEW_SIZE / 2,
      0.1,
      100,
    );
    this.camera.up.set(0, 0, -1);
    const initialTarget = this.cameraTarget(game.state);
    this.camera.position.set(initialTarget.x, 20, initialTarget.y);
    this.camera.lookAt(initialTarget.x, 0, initialTarget.y);

    this.resize();
    this.loadState(game.state);
    this.bindEvents();
    window.addEventListener('resize', this.resize);
    this.canvas.addEventListener('click', this.handleClick);
    this.frame = requestAnimationFrame(this.animate);
  }

  private bindEvents(): void {
    this.disposers.push(this.game.events.on(EV.STATE_CHANGED, () => this.sync(this.game.state)));
    this.disposers.push(this.game.events.on(EV.MODE_CHANGED, () => this.loadState(this.game.state)));
    this.disposers.push(this.game.events.on(EV.DAMAGE, (payload: FloatPayload) => this.spawnFloat(payload, false)));
    this.disposers.push(this.game.events.on(EV.HEAL, (payload: FloatPayload) => this.spawnFloat(payload, true)));
  }

  private cameraTarget(state: GameState): { x: number; y: number } {
    const aspect = INTERNAL_W / INTERNAL_H;
    const halfWidth = VIEW_SIZE * aspect / 2;
    const halfHeight = VIEW_SIZE / 2;
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
    // The whole 20-tile width fits at this resolution; center it instead of
    // showing a large empty margin when the Wanderer is on the western edge.
    const x = state.width <= halfWidth * 2
      ? (state.width - 1) / 2
      : clamp(state.player.x, halfWidth - 0.5, state.width - halfWidth + 0.5);
    const y = state.height <= halfHeight * 2
      ? (state.height - 1) / 2
      : clamp(state.player.y, halfHeight - 0.5, state.height - halfHeight + 0.5);
    return { x, y };
  }

  private resize = (): void => {
    const scale = Math.min(window.innerWidth / INTERNAL_W, window.innerHeight / INTERNAL_H);
    const width = Math.max(1, Math.floor(INTERNAL_W * scale));
    const height = Math.max(1, Math.floor(INTERNAL_H * scale));
    this.canvas.style.inset = 'auto';
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.style.left = `${Math.floor((window.innerWidth - width) / 2)}px`;
    this.canvas.style.top = `${Math.floor((window.innerHeight - height) / 2)}px`;
  };

  private handleClick = (event: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const point = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, point)) return;
    const x = Math.round(point.x);
    const y = Math.round(point.z);
    if (x < 0 || y < 0 || x >= this.game.state.width || y >= this.game.state.height) return;
    this.onSelectTile(x, y);
    if (this.game.mode === 'EXPEDITION' && this.game.canAct()) this.game.moveTo(x, y);
  };

  private materialForTile(terrain: Terrain, fog: FogState, variant: number, corruption: number): THREE.MeshBasicMaterial {
    const key = `${terrain}:${fog}:${variant}:${corruption}`;
    let material = this.tileMaterials.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ map: tileTexture(terrain, fog, variant, corruption) });
      this.tileMaterials.set(key, material);
    }
    return material;
  }

  private materialForSprite(key: string, texture: THREE.Texture): THREE.MeshBasicMaterial {
    let material = this.spriteMaterials.get(key);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
      this.spriteMaterials.set(key, material);
    }
    return material;
  }

  private makeSprite(key: string, kind: SpriteKind, scale: number, x: number, y: number, height = 0.05): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.spriteGeometry,
      this.materialForSprite(key, spriteTexture(kind)),
    );
    mesh.scale.set(scale, 1, scale);
    mesh.position.set(x, height, y);
    mesh.renderOrder = 2;
    return mesh;
  }

  private loadState(state: GameState): void {
    this.stateRef = state;
    this.terrainGroup.clear();
    this.objectGroup.clear();
    this.characterGroup.clear();
    this.tileMeshes = [];
    this.enemyMeshes.clear();
    for (const tile of state.tiles) {
      const mesh = new THREE.Mesh(this.tileGeometry, this.materialForTile(tile.terrain, tile.explored, 0, 0));
      mesh.position.set(tile.x, 0, tile.y);
      mesh.renderOrder = 0;
      this.terrainGroup.add(mesh);
      this.tileMeshes.push(mesh);
    }
    if (!this.playerMesh) {
      this.playerMesh = this.makeSprite('player', 'player', 1.18, state.player.x, state.player.y, 0.1);
    } else {
      this.playerMesh.position.set(state.player.x, 0.1, state.player.y);
    }
    this.characterGroup.add(this.playerMesh);
    this.sync(state, true);
  }

  private sync(state: GameState, force = false): void {
    if (this.stateRef !== state) {
      this.loadState(state);
      return;
    }
    const phase = this.game.phase;
    const corruption = phase === 'ECLIPSE' || phase === 'WARDEN_AWAKENS' ? 1 : phase === 'THE_HUNT' ? 0.35 : 0;
    for (let i = 0; i < state.tiles.length; i++) {
      const tile = state.tiles[i];
      const mesh = this.tileMeshes[i];
      if (!mesh) continue;
      const variant = (tile.x * 7 + tile.y * 13) % 4;
      mesh.material = this.materialForTile(tile.terrain, tile.explored, variant, tile.explored === FogState.Discovered ? corruption : 0);
    }

    this.objectGroup.clear();
    for (const poi of state.pois) {
      if (poi.state === 'UNDISCOVERED') continue;
      const mesh = this.makeSprite(`poi:${poi.type}`, poi.type, poi.type === 'ANCIENT_TEMPLE' ? 1.25 : 1.05, poi.x, poi.y, 0.04);
      this.objectGroup.add(mesh);
    }
    for (const clue of state.clues) {
      if (!clue.discovered) continue;
      const mesh = this.makeSprite(`clue:${clue.type}`, clue.type, 0.62, clue.x + 0.22, clue.y + 0.22, 0.06);
      this.objectGroup.add(mesh);
    }
    for (const tile of state.tiles) {
      if (!tile.resource || tile.resource.taken || tile.explored === FogState.Unknown) continue;
      const kind = `resource-${tile.resource.type}` as SpriteKind;
      const mesh = this.makeSprite(kind, kind, 0.42, tile.x - 0.25, tile.y - 0.25, 0.07);
      this.objectGroup.add(mesh);
    }

    // Remove enemy meshes that no longer exist or are no longer visible.
    for (const [id, mesh] of this.enemyMeshes) {
      const enemy = state.enemies.find((e) => e.id === id);
      const tile = enemy ? tileAt(state, enemy.x, enemy.y) : null;
      if (!enemy || !tile?.visible) {
        const marker = mesh.userData.intentMesh as THREE.Mesh | undefined;
        if (marker) this.characterGroup.remove(marker);
        this.characterGroup.remove(mesh);
        this.enemyMeshes.delete(id);
      }
    }
    for (const enemy of state.enemies) {
      const tile = tileAt(state, enemy.x, enemy.y);
      if (!tile?.visible) continue;
      let mesh = this.enemyMeshes.get(enemy.id);
      if (!mesh) {
        const scale = enemy.type === EnemyType.Warden ? 1.45 : 1.05;
        mesh = this.makeSprite(`enemy:${enemy.type}`, enemy.type, scale, enemy.x, enemy.y, 0.1);
        this.enemyMeshes.set(enemy.id, mesh);
        this.characterGroup.add(mesh);
      }
      mesh.userData.targetX = enemy.x;
      mesh.userData.targetZ = enemy.y;
      // Intent is a separate small pixel marker, visible before the enemy acts.
      const oldIntent = mesh.userData.intent as string | undefined;
      const nextIntent = enemy.intent?.action;
      if (oldIntent !== nextIntent) {
        const old = mesh.userData.intentMesh as THREE.Mesh | undefined;
        if (old) this.characterGroup.remove(old);
        if (nextIntent) {
          const marker = new THREE.Mesh(
            this.spriteGeometry,
            this.materialForSprite(`intent:${nextIntent}`, intentTexture(nextIntent as IntentAction)),
          );
          marker.scale.set(0.34, 1, 0.34);
          marker.position.set(enemy.x + 0.35, 0.16, enemy.y - 0.38);
          marker.userData.enemyId = enemy.id;
          marker.renderOrder = 3;
          this.characterGroup.add(marker);
          mesh.userData.intentMesh = marker;
        } else {
          delete mesh.userData.intentMesh;
        }
        mesh.userData.intent = nextIntent;
      } else if (mesh.userData.intentMesh) {
        const marker = mesh.userData.intentMesh as THREE.Mesh;
        marker.position.set(enemy.x + 0.35, 0.16, enemy.y - 0.38);
      }
    }

    if (this.playerMesh) {
      this.playerMesh.userData.targetX = state.player.x;
      this.playerMesh.userData.targetZ = state.player.y;
    }
    if (force && this.playerMesh) this.playerMesh.position.set(state.player.x, 0.1, state.player.y);
  }

  private spawnFloat(payload: FloatPayload, healing: boolean): void {
    const layer = document.getElementById('float-layer');
    if (!layer) return;
    const point = new THREE.Vector3(payload.x, 0.25, payload.y).project(this.camera);
    const scale = this.canvas.clientWidth / INTERNAL_W || 1;
    const element = document.createElement('div');
    element.className = `float-text ${healing ? 'float-heal' : payload.target === 'enemy' ? 'float-magic' : 'float-dmg'}`;
    element.textContent = `${healing ? '+' : payload.amount === 0 ? 'BLOCK' : '-'}${healing || payload.amount === 0 ? '' : payload.amount}${healing ? payload.amount : ''}`;
    element.style.left = `${this.canvas.offsetLeft + ((point.x + 1) / 2) * INTERNAL_W * scale}px`;
    element.style.top = `${this.canvas.offsetTop + ((1 - point.y) / 2) * INTERNAL_H * scale}px`;
    layer.appendChild(element);
    window.setTimeout(() => element.remove(), 950);
  }

  private animate = (time: number): void => {
    if (this.destroyed) return;
    const dt = Math.min(0.05, (time - this.lastTime) / 1000 || 0.016);
    this.lastTime = time;
    const state = this.game.state;
    const ease = 1 - Math.exp(-dt * 18);
    if (this.playerMesh) {
      this.playerMesh.position.x += ((this.playerMesh.userData.targetX ?? state.player.x) - this.playerMesh.position.x) * ease;
      this.playerMesh.position.z += ((this.playerMesh.userData.targetZ ?? state.player.y) - this.playerMesh.position.z) * ease;
    }
    for (const [id, mesh] of this.enemyMeshes) {
      const enemy = state.enemies.find((e) => e.id === id);
      if (!enemy) continue;
      mesh.position.x += ((mesh.userData.targetX ?? enemy.x) - mesh.position.x) * ease;
      mesh.position.z += ((mesh.userData.targetZ ?? enemy.y) - mesh.position.z) * ease;
      const marker = mesh.userData.intentMesh as THREE.Mesh | undefined;
      if (marker) {
        marker.position.x += ((enemy.x + 0.35) - marker.position.x) * ease;
        marker.position.z += ((enemy.y - 0.38) - marker.position.z) * ease;
      }
    }
    const cameraEase = 1 - Math.exp(-dt * 10);
    const target = this.cameraTarget(state);
    this.camera.position.x += (target.x - this.camera.position.x) * cameraEase;
    this.camera.position.z += (target.y - this.camera.position.z) * cameraEase;
    this.camera.lookAt(this.camera.position.x, 0, this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.animate);
  };

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('click', this.handleClick);
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
    this.tileGeometry.dispose();
    this.spriteGeometry.dispose();
    for (const material of this.tileMaterials.values()) material.dispose();
    for (const material of this.spriteMaterials.values()) material.dispose();
    this.tileMaterials.clear();
    this.spriteMaterials.clear();
    this.renderer.dispose();
    disposeProceduralTextures();
  }
}
