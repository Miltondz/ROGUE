// ============================================================
// POI choice rules. A choice returns a plain outcome for the
// controller to present; it does not own UI or rendering.
// ============================================================
import {
  ArtifactId,
  GameState,
  InventoryItem,
  PointOfInterest,
  POIType,
  ResourceType,
  SettlementUpgrades,
} from '../core/types';
import { revealArea } from './Fog';
import { addResource, grantArtifact } from './Inventory';

export interface InteractionOutcome {
  valid: boolean;
  leave: boolean;
  awakening: number;
  resolve: boolean;
  engageDen: boolean;
  revealPois: boolean;
  revealRadius: number;
  playerDamage: number;
  resourceItems: InventoryItem[];
  artifactItem?: InventoryItem;
  artifactId?: ArtifactId;
  fragmentItem?: InventoryItem;
  message?: string;
  messageKind: 'info' | 'reward' | 'phase';
}

function outcome(): InteractionOutcome {
  return {
    valid: true,
    leave: false,
    awakening: 0,
    resolve: false,
    engageDen: false,
    revealPois: false,
    revealRadius: 0,
    playerDamage: 0,
    resourceItems: [],
    messageKind: 'info',
  };
}

function resources(state: GameState, result: InteractionOutcome, ...types: ResourceType[]): void {
  for (const type of types) result.resourceItems.push(addResource(state, type));
}

function artifact(
  state: GameState,
  result: InteractionOutcome,
  id: ArtifactId | undefined,
  upgrades: SettlementUpgrades,
): void {
  const grant = grantArtifact(state, id, upgrades);
  if (!grant.item) return;
  if (grant.duplicate) {
    result.resourceItems.push(grant.item);
    result.message = 'The artifact crumbles into an old relic.';
  } else {
    result.artifactItem = grant.item;
    result.artifactId = id;
  }
}

/** Apply a choice to plain state and describe the resulting presentation events. */
export function applyPoiChoice(
  state: GameState,
  poi: PointOfInterest,
  choice: string,
  upgrades: SettlementUpgrades,
): InteractionOutcome {
  const result = outcome();
  if (poi.resolved) return { ...result, valid: false };
  switch (`${poi.type}:${choice}`) {
    case `${POIType.AbandonedCamp}:search`:
      resources(state, result, 'HERB', 'ORE');
      result.resolve = true;
      result.awakening = 2;
      result.message = 'Supplies recovered. The noise carries.';
      result.messageKind = 'reward';
      break;
    case `${POIType.AbandonedCamp}:aid`:
      result.playerDamage = Math.min(3, state.player.hp - 1);
      state.player.hp = Math.max(1, state.player.hp - 3);
      resources(state, result, 'HERB');
      revealArea(state, state.player, 6);
      result.revealPois = true;
      result.revealRadius = 6;
      result.resolve = true;
      result.awakening = 1;
      result.message = 'You help the wanderer and mark nearby locations.';
      result.messageKind = 'reward';
      break;
    case `${POIType.AncientShrine}:bless`:
      artifact(state, result, poi.rewardArtifact, upgrades);
      result.resolve = true;
      result.awakening = 3;
      result.message = 'The old blessing settles into your bones.';
      result.messageKind = 'reward';
      break;
    case `${POIType.AncientShrine}:desolate`:
      resources(state, result, 'RELIC', 'ORE');
      result.playerDamage = Math.min(2, state.player.hp - 1);
      state.player.hp = Math.max(1, state.player.hp - 2);
      result.resolve = true;
      result.awakening = 4;
      result.message = 'The altar breaks. Something answers.';
      result.messageKind = 'phase';
      break;
    case `${POIType.ForgottenTower}:search`:
      artifact(state, result, poi.rewardArtifact, upgrades);
      result.resolve = true;
      result.awakening = 2;
      break;
    case `${POIType.ForgottenTower}:overview`:
      revealArea(state, state.player, 7);
      result.revealPois = true;
      result.revealRadius = 7;
      result.resolve = true;
      result.awakening = 1;
      result.message = 'From the tower, the region opens before you.';
      result.messageKind = 'reward';
      break;
    case `${POIType.MonsterDen}:face`:
      result.engageDen = true;
      result.awakening = 1;
      result.message = 'You enter the den. Weapons ready.';
      result.messageKind = 'phase';
      break;
    case `${POIType.AncientTemple}:take`: {
      if (state.player.hasFragment) return { ...result, valid: false };
      state.player.hasFragment = true;
      const fragment: InventoryItem = {
        id: `fragment-${state.seed}`,
        kind: 'FRAGMENT',
        name: 'Ancient Fragment',
      };
      state.player.inventory.push(fragment);
      result.fragmentItem = fragment;
      result.resolve = true;
      result.awakening = 3;
      result.message = 'Ancient Fragment acquired. Return to the settlement!';
      result.messageKind = 'reward';
      break;
    }
    case `${POIType.MonsterDen}:leave`:
    case `${POIType.AncientTemple}:leave`:
      result.leave = true;
      break;
    default:
      result.valid = false;
  }
  return result;
}
