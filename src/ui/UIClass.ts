// ============================================================
// Vanilla TypeScript HTML/CSS UI. No React and no game-rule state.
// ============================================================
import { EV } from '../core/events';
import {
  ArtifactId,
  GameState,
  POIType,
} from '../core/types';
import { AudioBus } from '../game/Audio';
import { ARTIFACTS, ALL_ARTIFACT_IDS, compassTarget } from '../game/Artifacts';
import { PHASE_INFO } from '../game/Awakening';
import { intentLabel, nearestEnemy } from '../game/Combat';
import { Game } from '../game/Game';
import { tileAt } from '../game/grid';
import {
  BUILDING_INFO,
  Building,
  canUpgrade,
  upgradeCost,
} from '../game/Settlement';

type ModalKind = 'settlement' | 'poi' | 'extraction' | 'result' | 'help' | 'pause' | null;

export class UIClass {
  private game: Game;
  private audio: AudioBus;
  private root: HTMLElement;
  private overlay: HTMLElement;
  private modal: HTMLElement;
  private selected = { x: 0, y: 0 };
  private modalKind: ModalKind = null;
  private helpReturn: ModalKind = null;
  private combatLog: string[] = [];
  private disposers: (() => void)[] = [];

  constructor(game: Game, root: HTMLElement, audio: AudioBus) {
    this.game = game;
    this.audio = audio;
    this.root = root;
    this.root.innerHTML = `
      <div id="hud-topleft" class="panel">
        <div class="title">THE WANDERER</div>
        <div class="stat-row"><span class="stat-label">HP</span><div class="bar hp"><div class="fill" id="hp-fill"></div><div class="txt" id="hp-text"></div></div></div>
        <div class="stat-row"><span class="stat-label">MAG</span><div class="bar mana"><div class="fill" id="mana-fill"></div><div class="txt" id="mana-text"></div></div></div>
        <div class="subtle" id="player-stats"></div>
      </div>
      <div id="hud-topright" class="panel">
        <div class="title">THE AWAKENING</div>
        <div class="stat-row"><div class="bar awaken"><div class="fill" id="awaken-fill"></div><div class="txt" id="awaken-text"></div></div></div>
        <div class="phase-name" id="phase-name"></div>
        <div class="subtle" id="expedition-meta"></div>
      </div>
      <div id="info-panel" class="panel"><div id="tile-info"></div><div class="subtle" id="combat-log" style="margin-top:6px"></div></div>
      <div id="side-panel" class="panel"><h3>FIELD NOTES</h3><div id="notes-list"></div></div>
      <div id="interact-prompt"></div>
      <div id="toast-layer"></div>
      <div id="compass"><div class="arrow" id="compass-arrow">➤</div><div class="dist" id="compass-dist"></div></div>
      <div id="hud-bottom">
        <div class="panel action-group">
          <button class="ak-btn" id="action-attack" data-action="attack">ATTACK</button>
          <button class="ak-btn" id="action-defend" data-action="defend">DEFEND</button>
          <button class="ak-btn" id="action-magic" data-action="magic">MAGIC</button>
          <button class="ak-btn" id="action-interact" data-action="interact">INTERACT</button>
          <button class="ak-btn primary" id="action-extract" data-action="extract">EXTRACT</button>
        </div>
        <div class="panel inv-slots" id="inventory"></div>
        <div class="controls-hint">WASD / ARROWS · CLICK TO MOVE<br>E INTERACT · SPACE CONFIRM · ESC PAUSE<br><button class="ak-btn sound-btn" id="sound-toggle" data-action="toggle-sound">SOUND ON</button></div>
      </div>
      <div id="overlay"><div class="modal" id="modal"></div></div>
    `;
    this.overlay = this.root.querySelector('#overlay')!;
    this.modal = this.root.querySelector('#modal')!;
    this.bindEvents();
    this.selected = { x: game.state.player.x, y: game.state.player.y };
    this.renderHUD();
    this.showSettlement();
  }

  private bindEvents(): void {
    this.disposers.push(this.game.events.on(EV.STATE_CHANGED, () => {
      this.renderHUD();
      if (this.modalKind === 'settlement') this.renderSettlement();
      if (this.modalKind === 'result') this.renderResult();
    }));
    this.disposers.push(this.game.events.on(EV.MODE_CHANGED, (mode: string) => this.renderMode(mode)));
    this.disposers.push(this.game.events.on(EV.TOAST, (payload: { text: string; kind: string }) => this.toast(payload.text, payload.kind)));
    this.disposers.push(this.game.events.on(EV.COMBAT_LOG, (text: string) => {
      this.combatLog.push(text);
      if (this.combatLog.length > 4) this.combatLog.shift();
      this.renderInfo();
    }));

    this.root.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const button = target.closest('button') as HTMLButtonElement | null;
      if (!button) return;
      const action = button.dataset.action;
      if (action === 'attack') this.game.attack();
      if (action === 'defend') this.game.defend();
      if (action === 'magic') this.game.magic();
      if (action === 'interact') this.openInteraction();
      if (action === 'extract') {
        if (this.game.isAtSettlement()) this.showExtraction();
      }
      if (action === 'choice') {
        const poi = button.dataset.poi!;
        const choice = button.dataset.choice!;
        this.closeOverlay();
        this.game.resolvePoiChoice(poi, choice);
        this.renderHUD();
      }
      if (action === 'begin') this.game.startExpedition();
      if (action === 'begin-seed') {
        const input = this.modal.querySelector<HTMLInputElement>('#seed-input');
        const value = Number(input?.value);
        if (!input || input.value.trim() === '' || !Number.isFinite(value)) {
          this.toast('Enter a numeric seed.', 'info');
        } else {
          this.game.startExpedition((Math.floor(Math.abs(value)) || 1) >>> 0);
        }
      }
      if (action === 'upgrade') this.game.upgrade(button.dataset.building as Building);
      if (action === 'equip') this.game.equipArtifact(button.dataset.artifact as ArtifactId);
      if (action === 'help') this.showHelp();
      if (action === 'resume') this.closeOverlay();
      if (action === 'close') this.closeCurrentModal();
      if (action === 'extract-confirm') {
        this.closeOverlay();
        this.game.extract();
      }
      if (action === 'result-settlement') this.game.returnToSettlement();
      if (action === 'toggle-artifact') this.game.toggleArtifact(button.dataset.artifact as ArtifactId);
      if (action === 'toggle-sound') {
        const muted = this.audio.toggleMuted();
        button.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
      }
    });

    window.addEventListener('keydown', this.handleKey);
  }

  private handleKey = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      event.preventDefault();
      if (this.overlay.classList.contains('show')) {
        if (this.modalKind === 'settlement' || this.modalKind === 'result') return;
        this.closeCurrentModal();
      } else if (this.game.mode === 'EXPEDITION') {
        this.showPause();
      }
      return;
    }
    if (this.overlay.classList.contains('show')) {
      if (key === 'enter' && (event.target as HTMLElement | null)?.id === 'seed-input') {
        event.preventDefault();
        this.modal.querySelector<HTMLButtonElement>('[data-action="begin-seed"]')?.click();
        return;
      }
      if (key === ' ' || key === 'enter') {
        event.preventDefault();
        const primary = this.modal.querySelector<HTMLButtonElement>('[data-primary="true"]');
        primary?.click();
      }
      return;
    }
    if (this.game.mode !== 'EXPEDITION') return;
    const directions: Record<string, [number, number]> = {
      w: [0, -1], arrowup: [0, -1],
      s: [0, 1], arrowdown: [0, 1],
      a: [-1, 0], arrowleft: [-1, 0],
      d: [1, 0], arrowright: [1, 0],
    };
    if (directions[key]) {
      event.preventDefault();
      const [dx, dy] = directions[key];
      this.game.movePlayer(dx, dy);
      return;
    }
    if (key === 'e' || key === ' ') {
      event.preventDefault();
      this.openInteraction();
    }
  };

  private renderMode(mode: string): void {
    this.renderHUD();
    if (mode === 'EXPEDITION') {
      this.closeOverlay();
      this.combatLog = [];
      this.selected = { x: this.game.state.player.x, y: this.game.state.player.y };
    } else if (mode === 'SETTLEMENT') {
      this.showSettlement();
    } else if (mode === 'RESULT') {
      this.renderResult();
    }
  }

  private openModal(kind: ModalKind, html: string): void {
    this.modalKind = kind;
    this.modal.innerHTML = html;
    this.overlay.classList.add('show');
    this.game.setUIBlocked(true);
  }

  private closeOverlay(): void {
    this.overlay.classList.remove('show');
    this.modalKind = null;
    this.helpReturn = null;
    this.game.setUIBlocked(false);
    this.renderHUD();
  }

  private closeCurrentModal(): void {
    if (this.modalKind === 'help' && this.helpReturn) {
      const returnTo = this.helpReturn;
      this.helpReturn = null;
      if (returnTo === 'settlement') this.showSettlement();
      else if (returnTo === 'pause') this.showPause();
      else this.closeOverlay();
      return;
    }
    this.closeOverlay();
  }

  private showSettlement(): void {
    this.renderSettlement();
  }

  private renderSettlement(): void {
    const save = this.game.save;
    const buildings = (Object.keys(BUILDING_INFO) as Building[]).map((building) => {
      const info = BUILDING_INFO[building];
      const level = save.upgrades[building];
      const cost = upgradeCost(building, level);
      const disabled = !canUpgrade(save, building) ? 'disabled' : '';
      const label = cost === null ? 'MAX LEVEL' : `UPGRADE · ${cost} ASH`;
      return `<div class="building">
        <div><div class="b-name">${info.name} <span class="b-level">LV ${level}</span></div>
        <div class="b-effect">${info.description} ${info.effect(level)}</div></div>
        <button class="ak-btn" data-action="upgrade" data-building="${building}" ${disabled}>${label}</button>
      </div>`;
    }).join('');
    const artifacts = ALL_ARTIFACT_IDS.map((id) => {
      const artifact = ARTIFACTS[id];
      const unlocked = save.unlockedArtifacts.includes(id);
      const equipped = save.equipped.includes(id);
      if (!unlocked) return `<span class="artifact-chip locked" title="Find this artifact during an expedition">${artifact.glyph} ${artifact.name} · LOCKED</span>`;
      return `<button class="artifact-chip ${equipped ? 'equipped' : ''}" data-action="equip" data-artifact="${id}" title="${artifact.description}">${artifact.glyph} ${artifact.name}${equipped ? ' · EQUIPPED' : ''}</button>`;
    }).join('');
    this.openModal('settlement', `
      <h1>ASHEN KINGDOMS</h1>
      <div class="big-sub">A SMALL KINGDOM · A WIDE UNKNOWN</div>
      <p>The old region is waking. Take the contract, read the land, and return with your loot.</p>
      <p><span class="tag-pill">ASH ${save.ash}</span><span class="tag-pill">FRAGMENTS ${save.fragments}</span><span class="tag-pill">RUNS ${save.expeditionsCompleted}</span></p>
      <h2>SETTLEMENT</h2>
      ${buildings}
      <h2>ARTIFACTS · ${save.equipped.length}/3 EQUIPPED</h2>
      <div>${artifacts}</div>
      <p class="small">Click an unlocked artifact to equip or unequip it. Find new artifacts in towers and shrines.</p>
      <div class="row">
        <button class="ak-btn primary" data-action="begin" data-primary="true">BEGIN EXPEDITION</button>
        <button class="ak-btn" data-action="help">FIELD GUIDE</button>
      </div>
      <p class="small">Next contract: THE HOLLOW SHRINE · a new seed is generated each time.</p>
      <div class="row seed-row"><input id="seed-input" type="number" min="1" step="1" placeholder="SEED (optional)" /><button class="ak-btn" data-action="begin-seed">BEGIN WITH SEED</button></div>
    `);
  }

  private showHelp(): void {
    this.helpReturn = this.modalKind === 'help' ? this.helpReturn : this.modalKind;
    this.openModal('help', `
      <h1>FIELD GUIDE</h1>
      <h2>EXPLORE</h2>
      <p>Move with WASD, arrow keys, or click a reachable tile. Mountain tiles are blocked. Your vision reveals terrain; stepping on a tile marks it discovered.</p>
      <p>Watch for smoke, circling birds, strange lights, and broken trees. Clues are kept in FIELD NOTES and point approximately toward a mystery.</p>
      <h2>DECIDE</h2>
      <p>Press E or Space near a point of interest. Camps, shrines, dens, towers, and the temple offer different risks and rewards.</p>
      <h2>SURVIVE</h2>
      <p>ATTACK adjacent enemies, MAGIC at range, DEFEND to reduce the next hit, or move away. Enemy intent is shown above them before they act.</p>
      <p>The Awakening rises as you act. At 24 the Warden wakes; extraction is still possible. Return to the settlement tile and press E to secure rewards.</p>
      <h2>CONTROLS</h2>
      <p class="small">WASD / arrows / click · E interact · Space confirm · Esc pause or close · click inventory artifacts to equip.</p>
      <div class="row"><button class="ak-btn primary" data-action="close" data-primary="true">CLOSE</button></div>
    `);
  }

  private showPause(): void {
    this.openModal('pause', `
      <h1>PAUSED</h1>
      <p>The region waits. Your current expedition is still active.</p>
      <div class="row"><button class="ak-btn primary" data-action="resume" data-primary="true">RESUME</button><button class="ak-btn" data-action="help">FIELD GUIDE</button></div>
    `);
  }

  private openInteraction(): void {
    const interaction = this.game.getInteraction();
    if (!interaction) return;
    if (interaction.kind === 'extraction') this.showExtraction();
    else this.showPoi(interaction.poi);
  }

  private showPoi(poi: import('../core/types').PointOfInterest): void {
    if (poi.resolved) {
      this.openModal('poi', `<h1>${poi.name}</h1><p>${poi.description}</p><p class="small">This location has already given what it will give.</p><div class="row"><button class="ak-btn" data-action="close" data-primary="true">CLOSE</button></div>`);
      return;
    }
    let choices: { id: string; title: string; description: string; risk?: string }[] = [];
    switch (poi.type) {
      case POIType.AbandonedCamp:
        choices = [
          { id: 'search', title: 'Search the supplies', description: 'Gain herbs and ore. Noise raises Awakening by 2.', risk: 'NOISY' },
          { id: 'aid', title: 'Help the wounded explorer', description: 'Lose 3 HP, gain a herb, and reveal nearby locations.', risk: 'COSTS HP' },
        ];
        break;
      case POIType.AncientShrine:
        choices = [
          { id: 'bless', title: 'Accept the blessing', description: 'Receive this shrine\'s artifact. Awakening +3.', risk: 'POWER HAS A PRICE' },
          { id: 'desolate', title: 'Desolate the altar', description: 'Gain relic and ore, lose 2 HP. Awakening +4.', risk: 'DANGEROUS' },
        ];
        break;
      case POIType.MonsterDen:
        choices = [
          { id: 'face', title: 'Enter and face the creature', description: 'Engage the den enemy and prepare for combat.', risk: 'COMBAT' },
          { id: 'leave', title: 'Back away', description: 'Leave the den unresolved and keep exploring.', risk: 'NO REWARD' },
        ];
        break;
      case POIType.ForgottenTower:
        choices = [
          { id: 'search', title: 'Search for the artifact', description: 'Take the tower\'s artifact. Awakening +2.', risk: 'UNKNOWN GUARDIAN' },
          { id: 'overview', title: 'Climb for an overview', description: 'Reveal terrain and nearby POIs. Awakening +1.', risk: 'NO ARTIFACT THIS TIME' },
        ];
        break;
      case POIType.AncientTemple:
        choices = [
          { id: 'take', title: 'Take the ancient fragment', description: 'Complete THE HOLLOW SHRINE objective. Awakening +3.', risk: 'THE REGION WILL NOTICE' },
          { id: 'leave', title: 'Leave the fragment untouched', description: 'Return later; the temple remains unresolved.', risk: 'OBJECTIVE INCOMPLETE' },
        ];
        break;
    }
    const buttons = choices.map((choice, index) => `<button class="choice" data-action="choice" data-poi="${poi.id}" data-choice="${choice.id}" ${index === 0 ? 'data-primary="true"' : ''}>
      <div class="c-title">${choice.title}</div><div class="c-desc">${choice.description}</div>${choice.risk ? `<div class="c-risk">${choice.risk}</div>` : ''}
    </button>`).join('');
    this.openModal('poi', `<h1>${poi.name}</h1><p>${poi.description}</p><div class="small">Choose carefully. Important actions wake the region.</div>${buttons}<div class="row"><button class="ak-btn" data-action="close">LEAVE</button></div>`);
  }

  private showExtraction(): void {
    if (!this.game.isAtSettlement()) return;
    const preview = this.game.getExtractionPreview();
    this.openModal('extraction', `
      <h1>EXTRACT REWARDS</h1>
      <p>The settlement walls are close. Returning now secures this expedition's unsecured loot.</p>
      <p><span class="tag-pill">ASH +${preview.ash}</span><span class="tag-pill">FRAGMENT ${preview.fragment ? 'YES' : 'NO'}</span><span class="tag-pill">RESOURCES ${preview.resources}</span></p>
      <p class="small">Knowledge kept: ${preview.knowledge} discoveries. Artifacts in pack: ${preview.artifacts.length}.</p>
      <div class="row"><button class="ak-btn primary" data-action="extract-confirm" data-primary="true">SECURE & RETURN</button><button class="ak-btn" data-action="close">NOT YET</button></div>
    `);
  }

  private renderResult(): void {
    const result = this.game.result;
    if (!result) return;
    const secured = result.artifactsSecured.map((id) => ARTIFACTS[id].name).join(', ') || 'None new';
    const lost = result.artifactsLost.map((id) => ARTIFACTS[id].name).join(', ') || 'None';
    this.openModal('result', `
      <h1>${result.success ? 'EXPEDITION COMPLETE' : 'THE WANDERER FALLS'}</h1>
      <p>${result.message}</p>
      <h2>RECOVERED</h2>
      <p><span class="tag-pill">ASH +${result.ashGained}</span><span class="tag-pill">FRAGMENT ${result.fragment ? 'SECURED' : 'LOST'}</span><span class="tag-pill">RESOURCES ${result.resourcesSecured}</span></p>
      <p class="small">Artifacts secured: ${secured}</p>
      <h2>WHAT REMAINS</h2>
      <p class="small">Field notes and permanent unlocks are kept. ${result.success ? '' : `Lost artifacts: ${lost}. Lost resources: ${result.resourcesLost}.`}</p>
      <div class="row"><button class="ak-btn primary" data-action="result-settlement" data-primary="true">RETURN TO SETTLEMENT</button><button class="ak-btn" data-action="begin">NEW EXPEDITION</button></div>
    `);
  }

  private toast(text: string, kind: string): void {
    const layer = this.root.querySelector('#toast-layer')!;
    const element = document.createElement('div');
    element.className = `toast ${kind === 'phase' ? 'phase' : ''}`;
    element.textContent = text;
    layer.appendChild(element);
    while (layer.children.length > 4) layer.firstElementChild?.remove();
    window.setTimeout(() => element.remove(), 3600);
  }

  selectTile(x: number, y: number): void {
    this.selected = { x, y };
    this.renderInfo();
  }

  private renderHUD(): void {
    const state = this.game.state;
    const player = state.player;
    const setBar = (id: string, textId: string, value: number, max: number): void => {
      const fill = this.root.querySelector<HTMLElement>(`#${id}`);
      const text = this.root.querySelector<HTMLElement>(`#${textId}`);
      if (fill) fill.style.width = `${Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100))}%`;
      if (text) text.textContent = `${value}/${max}`;
    };
    setBar('hp-fill', 'hp-text', player.hp, player.maxHp);
    setBar('mana-fill', 'mana-text', player.mana, player.maxMana);
    setBar('awaken-fill', 'awaken-text', state.awakening, 24);
    const stats = this.root.querySelector('#player-stats');
    if (stats) stats.textContent = `ATK ${player.attack} · DEF ${player.defense} · MAGIC ${player.magic}`;
    const phase = this.root.querySelector('#phase-name');
    if (phase) {
      const info = PHASE_INFO[this.game.phase];
      phase.textContent = info.label;
      phase.className = `phase-name phase-${this.game.phase}`;
    }
    const meta = this.root.querySelector('#expedition-meta');
    if (meta) meta.textContent = `TURN ${state.turn} · SEED ${state.seed}`;

    const canAct = this.game.canAct();
    const attack = this.root.querySelector<HTMLButtonElement>('#action-attack');
    const defend = this.root.querySelector<HTMLButtonElement>('#action-defend');
    const magic = this.root.querySelector<HTMLButtonElement>('#action-magic');
    const interact = this.root.querySelector<HTMLButtonElement>('#action-interact');
    const extract = this.root.querySelector<HTMLButtonElement>('#action-extract');
    if (attack) attack.disabled = !canAct || !nearestEnemy(state, 1);
    if (defend) defend.disabled = !canAct;
    if (magic) magic.disabled = !canAct || player.mana < 2 || !nearestEnemy(state, 4, true);
    if (interact) interact.disabled = !canAct || !this.game.getInteraction();
    if (extract) extract.disabled = !canAct || !this.game.isAtSettlement();

    this.renderInventory();
    this.renderNotes();
    this.renderInfo();
    this.renderPrompt();
    this.renderCompass();
  }

  private renderInventory(): void {
    const container = this.root.querySelector('#inventory');
    if (!container) return;
    const player = this.game.state.player;
    const owned = this.game.getInventoryArtifactIds();
    const slots: string[] = [];
    for (const id of owned) {
      const artifact = ARTIFACTS[id];
      const equipped = player.artifacts.includes(id);
      slots.push(`<button class="inv-slot ${equipped ? 'has-fragment' : ''}" data-action="toggle-artifact" data-artifact="${id}" title="${artifact.name}: ${artifact.description}">${artifact.glyph}<span class="tag">${equipped ? 'ON' : 'PACK'}</span></button>`);
    }
    for (let i = owned.length; i < 3; i++) slots.push('<span class="inv-slot empty">·</span>');
    if (player.hasFragment) slots.push('<span class="inv-slot has-fragment" title="Ancient Fragment — secure it by extracting">✦</span>');
    const resources = player.inventory.filter((item) => item.kind === 'RESOURCE').length;
    if (resources) slots.push(`<span class="inv-slot" title="Unsecured resources">◆<span class="tag">${resources}</span></span>`);
    container.innerHTML = slots.join('');
  }

  private renderNotes(): void {
    const container = this.root.querySelector('#notes-list');
    if (!container) return;
    const notes = this.game.getFieldNotes();
    container.innerHTML = notes.length
      ? notes.slice().reverse().map((note) => `<div class="note"><div class="meta">${note.type.replace(/_/g, ' ')} · ${note.x},${note.y}</div>${note.text}</div>`).join('')
      : '<div class="subtle">No notes yet. Follow smoke, birds, lights, and broken trees.</div>';
  }

  private renderInfo(): void {
    const container = this.root.querySelector('#tile-info');
    if (!container) return;
    const state: GameState = this.game.state;
    const tile = tileAt(state, this.selected.x, this.selected.y);
    if (!tile) {
      container.innerHTML = '<span class="subtle">Select a tile.</span>';
      return;
    }
    const poi = state.pois.find((p) => p.x === tile.x && p.y === tile.y && p.state !== 'UNDISCOVERED');
    const clue = state.clues.find((c) => c.x === tile.x && c.y === tile.y && c.discovered);
    const enemy = state.enemies.find((e) => e.x === tile.x && e.y === tile.y && tile.visible);
    const lines = [
      `<div class="pi-name">${poi?.name ?? tile.terrain.replace(/_/g, ' ')}</div>`,
      `<div class="pi-desc">${tile.explored} · DANGER ${tile.danger}/3${tile.resource && !tile.resource.taken ? ` · ${tile.resource.type}` : ''}</div>`,
    ];
    if (poi) lines.push(`<div class="pi-desc">${poi.description}</div>`);
    if (clue) lines.push(`<div class="pi-desc">${clue.text}</div>`);
    if (enemy) lines.push(`<div class="pi-desc" style="color:var(--rust)">${enemy.type.replace(/_/g, ' ')} · ${enemy.hp}/${enemy.maxHp} HP · INTENT: ${intentLabel(enemy)}</div>`);
    container.innerHTML = lines.join('');
    const log = this.root.querySelector('#combat-log');
    if (log) log.innerHTML = this.combatLog.slice(-3).map((line) => `<div>${line}</div>`).join('');
  }

  private renderPrompt(): void {
    const prompt = this.root.querySelector<HTMLElement>('#interact-prompt');
    if (!prompt) return;
    const interaction = this.game.getInteraction();
    if (!interaction || this.overlay.classList.contains('show')) {
      prompt.style.display = 'none';
      return;
    }
    prompt.style.display = 'block';
    prompt.innerHTML = interaction.kind === 'extraction'
      ? '<b>E</b> — EXTRACT REWARDS'
      : `<b>E</b> — ${interaction.poi.resolved ? 'REVIEW' : 'INVESTIGATE'} ${interaction.poi.name}`;
  }

  private renderCompass(): void {
    const compass = this.root.querySelector<HTMLElement>('#compass');
    if (!compass) return;
    const target = compassTarget(this.game.state.player, this.game.state.pois);
    if (!target || this.game.mode !== 'EXPEDITION') {
      compass.classList.remove('show');
      return;
    }
    compass.classList.add('show');
    const dx = target.x - this.game.state.player.x;
    const dy = target.y - this.game.state.player.y;
    const arrow = this.root.querySelector<HTMLElement>('#compass-arrow');
    if (arrow) arrow.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    const distance = this.root.querySelector<HTMLElement>('#compass-dist');
    if (distance) distance.textContent = `${Math.abs(dx) + Math.abs(dy)} tiles · nearest mystery`;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleKey);
    for (const dispose of this.disposers) dispose();
    this.disposers = [];
  }
}
