import data from '../content/battle.json';

export type Terrain = 'road' | 'grass' | 'woods' | 'hill' | 'ford' | 'water' | 'wall';
export type MoveProfile = 'foot' | 'woods' | 'light' | 'mounted' | 'ford' | 'heavy' | 'flight';

/** Terrain cost table straight from battle.json. null = impassable. */
export const TERRAIN_COSTS = data.terrainCosts as Record<MoveProfile, Record<Terrain, number | null>>;

/** Defensive cover (damage reduction) per terrain. Flyers ignore cover. */
export const COVER: Record<Terrain, number> = { road: 0, grass: 0.15, woods: 0.3, hill: 0.3, ford: 0, water: 0, wall: 0 };

export const TERRAIN_NAMES: Record<Terrain, string> = {
  road: 'Road', grass: 'Grass', woods: 'Woods', hill: 'Hill', ford: 'Ford', water: 'Deep water', wall: 'Wall',
};

export function moveCost(profile: MoveProfile, t: Terrain): number | null { return TERRAIN_COSTS[profile][t]; }

/** Can a unit with this profile end its move on this terrain? Flyers can't land on deep water or walls. */
export function canLand(profile: MoveProfile, t: Terrain): boolean {
  if (t === 'wall' || t === 'water') return false;
  return moveCost(profile, t) != null;
}
