// Static game data: classes, growth, items, spells. Pure data, no rendering.
import battle from '../content/battle.json';
import type { MoveProfile } from './terrain';

export type WeaponType = 'sword' | 'bow' | 'staff' | 'spear' | 'lance' | 'fists' | 'dagger' | 'axe' | 'talon';
export type StatKey = 'maxHp' | 'maxMp' | 'atk' | 'def' | 'agi';

export interface ClassDef {
  id: string;
  name: string;
  promotedName: string;
  weapons: WeaponType[];
  /** Expected gain per level for each stat. Fractions are rolled with the seeded RNG. */
  growth: Record<StatKey, number>;
  /** Spells learned at class levels (before promotion). */
  spells?: { id: SpellId; rank: 1 | 2; level: number }[];
  movBonusPromoted?: number;
}

export const CLASSES: Record<string, ClassDef> = {
  warrior: { id: 'warrior', name: 'Warrior', promotedName: 'Knight-Errant', weapons: ['sword'], growth: { maxHp: 2.2, maxMp: 0, atk: 1.4, def: 1.2, agi: 0.9 } },
  ranger: { id: 'ranger', name: 'Ranger', promotedName: 'Pathfinder', weapons: ['bow'], growth: { maxHp: 1.5, maxMp: 0, atk: 1.5, def: 0.7, agi: 1.3 } },
  mage: {
    id: 'mage', name: 'Mage', promotedName: 'Wizard', weapons: ['staff'], growth: { maxHp: 1.2, maxMp: 2.0, atk: 0.8, def: 0.6, agi: 0.9 },
    spells: [{ id: 'ember', rank: 1, level: 1 }, { id: 'ember', rank: 2, level: 4 }],
  },
  monk: {
    id: 'monk', name: 'Monk', promotedName: 'Master', weapons: ['fists'], growth: { maxHp: 1.8, maxMp: 1.6, atk: 1.1, def: 0.9, agi: 1.1 },
    spells: [{ id: 'mend', rank: 1, level: 1 }, { id: 'mend', rank: 2, level: 5 }],
  },
  rider: { id: 'rider', name: 'Rider', promotedName: 'Paladin', weapons: ['spear', 'lance'], growth: { maxHp: 2.3, maxMp: 0, atk: 1.5, def: 1.1, agi: 0.7 }, movBonusPromoted: 1 },
  scout: { id: 'scout', name: 'Scout', promotedName: 'Shadow', weapons: ['dagger'], growth: { maxHp: 1.5, maxMp: 0, atk: 1.2, def: 0.7, agi: 1.6 }, movBonusPromoted: 1 },
  guard: { id: 'guard', name: 'Guard', promotedName: 'Bulwark', weapons: ['axe'], growth: { maxHp: 2.8, maxMp: 0, atk: 1.2, def: 1.7, agi: 0.4 } },
  wing: { id: 'wing', name: 'Wing', promotedName: 'Sky Lord', weapons: ['talon'], growth: { maxHp: 1.7, maxMp: 0, atk: 1.4, def: 0.8, agi: 1.3 } },
  // enemy classes
  soldier: { id: 'soldier', name: 'Veyran Soldier', promotedName: 'Veteran', weapons: ['sword'], growth: { maxHp: 2, maxMp: 0, atk: 1, def: 1, agi: 0.8 } },
  spearman: { id: 'spearman', name: 'Veyran Spearman', promotedName: 'Veteran', weapons: ['spear'], growth: { maxHp: 2, maxMp: 0, atk: 1, def: 1, agi: 0.6 } },
  archer: { id: 'archer', name: 'Veyran Archer', promotedName: 'Veteran', weapons: ['bow'], growth: { maxHp: 1.6, maxMp: 0, atk: 1.1, def: 0.6, agi: 1 } },
  hunter: { id: 'hunter', name: 'Veyran Hunter', promotedName: 'Veteran', weapons: ['dagger'], growth: { maxHp: 1.6, maxMp: 0, atk: 1.1, def: 0.7, agi: 1.2 } },
  acolyte: {
    id: 'acolyte', name: 'Open Eye Acolyte', promotedName: 'Adept', weapons: ['staff'], growth: { maxHp: 1.5, maxMp: 1.5, atk: 0.8, def: 0.8, agi: 0.9 },
    spells: [{ id: 'mend', rank: 1, level: 1 }],
  },
  warden: { id: 'warden', name: 'Open Eye Warden', promotedName: 'Adept', weapons: ['spear'], growth: { maxHp: 2, maxMp: 0, atk: 1.1, def: 1.1, agi: 0.7 } },
  extractor: { id: 'extractor', name: 'The Extractor', promotedName: 'The Extractor', weapons: ['staff'], growth: { maxHp: 3, maxMp: 2, atk: 1.3, def: 1.2, agi: 0.8 } },
};

/** Promotion multiplies growth and unlocks advanced equipment. */
export const PROMOTED_GROWTH = 1.35;
export const PROMOTION_MIN_LEVEL = 10;
export const PROMOTION_MAX_LEVEL = 20;

export type ItemKind = 'weapon' | 'consumable' | 'key';
export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
  weapon?: WeaponType;
  atk?: number;
  rangeMin?: number;
  rangeMax?: number;
  heal?: number;
  price: number;
  desc: string;
  /** Can't be discarded or handed over (retreat horn). */
  bound?: boolean;
  /** Needs a promoted class to equip. */
  advanced?: boolean;
}

export const ITEMS: Record<string, ItemDef> = {
  bronze_sword: { id: 'bronze_sword', name: 'Bronze Sword', kind: 'weapon', weapon: 'sword', atk: 3, rangeMin: 1, rangeMax: 1, price: 40, desc: 'A market-stall blade. ATK +3.' },
  iron_sword: { id: 'iron_sword', name: 'Iron Sword', kind: 'weapon', weapon: 'sword', atk: 5, rangeMin: 1, rangeMax: 1, price: 90, desc: 'Honest iron. ATK +5.' },
  steel_sword: { id: 'steel_sword', name: 'Steel Sword', kind: 'weapon', weapon: 'sword', atk: 9, rangeMin: 1, rangeMax: 1, price: 300, desc: 'Promoted swords only. ATK +9.', advanced: true },
  longbow: { id: 'longbow', name: 'Longbow', kind: 'weapon', weapon: 'bow', atk: 3, rangeMin: 2, rangeMax: 3, price: 60, desc: 'Range 2-3. Cannot shoot adjacent foes. ATK +3.' },
  yew_bow: { id: 'yew_bow', name: 'Yew Bow', kind: 'weapon', weapon: 'bow', atk: 5, rangeMin: 2, rangeMax: 3, price: 120, desc: 'Range 2-3. ATK +5.' },
  oak_staff: { id: 'oak_staff', name: 'Oak Staff', kind: 'weapon', weapon: 'staff', atk: 2, rangeMin: 1, rangeMax: 1, price: 30, desc: 'For walking, and for hitting. ATK +2.' },
  ash_staff: { id: 'ash_staff', name: 'Ash Staff', kind: 'weapon', weapon: 'staff', atk: 4, rangeMin: 1, rangeMax: 1, price: 80, desc: 'Lighter than it looks. ATK +4.' },
  cloth_wraps: { id: 'cloth_wraps', name: 'Cloth Wraps', kind: 'weapon', weapon: 'fists', atk: 2, rangeMin: 1, rangeMax: 1, price: 20, desc: 'Knuckle wraps. ATK +2.' },
  iron_knuckles: { id: 'iron_knuckles', name: 'Iron Knuckles', kind: 'weapon', weapon: 'fists', atk: 4, rangeMin: 1, rangeMax: 1, price: 80, desc: 'ATK +4.' },
  spear: { id: 'spear', name: 'Spear', kind: 'weapon', weapon: 'spear', atk: 3, rangeMin: 1, rangeMax: 2, price: 60, desc: 'Reaches 1-2 tiles. ATK +3.' },
  lance: { id: 'lance', name: 'Lance', kind: 'weapon', weapon: 'lance', atk: 6, rangeMin: 1, rangeMax: 1, price: 110, desc: 'Reaches 1 tile only. ATK +6.' },
  dagger: { id: 'dagger', name: 'Dagger', kind: 'weapon', weapon: 'dagger', atk: 2, rangeMin: 1, rangeMax: 1, price: 30, desc: 'ATK +2.' },
  hand_axe: { id: 'hand_axe', name: 'Hand Axe', kind: 'weapon', weapon: 'axe', atk: 4, rangeMin: 1, rangeMax: 1, price: 70, desc: 'ATK +4.' },
  talon_blade: { id: 'talon_blade', name: 'Talon Blade', kind: 'weapon', weapon: 'talon', atk: 3, rangeMin: 1, rangeMax: 1, price: 60, desc: 'Strapped to the wrist for diving strikes. ATK +3.' },
  herb: { id: 'herb', name: 'Healing Herb', kind: 'consumable', heal: 10, price: 10, desc: 'Restores 10 HP.' },
  hot_parcel: { id: 'hot_parcel', name: 'Hot Parcel', kind: 'consumable', heal: 6, price: 6, desc: 'Breakfast from the Bellford bakery. Still warm. Restores 6 HP.' },
  retreat_horn: { id: 'retreat_horn', name: 'Retreat Horn', kind: 'key', price: 0, desc: 'Blow it to withdraw the whole group to the sanctuary. Keeps your gold. Reusable.', bound: true },
};

export type SpellId = 'ember' | 'mend' | 'drain';
export interface SpellDef {
  id: SpellId;
  name: string;
  kind: 'damage' | 'heal';
  cost: [number, number];
  power: [number, number];
  range: number;
}
// Rank I: 2 MP, one target within 2 tiles. Rank II: 5 MP, adds cardinal neighbours.
export const SPELLS: Record<SpellId, SpellDef> = {
  ember: { id: 'ember', name: 'Ember', kind: 'damage', cost: [2, 5], power: [6, 9], range: 2 },
  mend: { id: 'mend', name: 'Mend', kind: 'heal', cost: [2, 5], power: [8, 13], range: 2 },
  // The extractor's telegraphed drain (enemy only).
  drain: { id: 'drain', name: 'Drain Sigil', kind: 'damage', cost: [0, 0], power: [7, 7], range: 4 },
};

export interface UnitTemplate {
  key: string;
  name: string;
  cls: string;
  profile: MoveProfile;
  MOV: number; HP: number; MP: number; ATK: number; DEF: number; AGI: number;
  weapon: string;
  items?: string[];
  res?: number;
  sprite: string;
  portrait?: string;
}

const WEAPON_BY_NAME: Record<string, string> = {
  Lead: 'bronze_sword', Nera: 'longbow', Orren: 'oak_staff', Sela: 'cloth_wraps', Brann: 'spear', Ivo: 'dagger', Tala: 'hand_axe', Venn: 'talon_blade',
};

/** The eight recruitable heroes, read from battle.json. ATK there is the total including starting gear. */
export const HEROES: Record<string, UnitTemplate> = Object.fromEntries(
  (battle.units as Array<Record<string, any>>).map((u) => {
    const key = u.name.toLowerCase();
    const weapon = WEAPON_BY_NAME[u.name];
    const w = ITEMS[weapon];
    const t: UnitTemplate = {
      key, name: u.name, cls: u.class, profile: u.profile as MoveProfile,
      MOV: u.MOV, HP: u.HP, MP: u.MP, ATK: u.ATK, DEF: u.DEF, AGI: u.AGI, weapon,
      sprite: key, portrait: key,
    };
    if (w.rangeMin !== u.rangeMin || w.rangeMax !== u.rangeMax) throw new Error(`range mismatch for ${u.name}`);
    return [key, t];
  }),
);

export const ENEMIES: Record<string, UnitTemplate> = {
  soldier: { key: 'soldier', name: 'Soldier', cls: 'soldier', profile: 'foot', MOV: 4, HP: 10, MP: 0, ATK: 8, DEF: 4, AGI: 6, weapon: 'bronze_sword', sprite: 'soldier' },
  spearman: { key: 'spearman', name: 'Spearman', cls: 'spearman', profile: 'foot', MOV: 4, HP: 10, MP: 0, ATK: 8, DEF: 4, AGI: 5, weapon: 'spear', sprite: 'spearman' },
  archer: { key: 'archer', name: 'Archer', cls: 'archer', profile: 'foot', MOV: 4, HP: 10, MP: 0, ATK: 8, DEF: 2, AGI: 6, weapon: 'longbow', sprite: 'archer' },
  hunter: { key: 'hunter', name: 'Hunter', cls: 'hunter', profile: 'light', MOV: 5, HP: 10, MP: 0, ATK: 8, DEF: 3, AGI: 8, weapon: 'dagger', sprite: 'hunter' },
  acolyte: { key: 'acolyte', name: 'Acolyte', cls: 'acolyte', profile: 'foot', MOV: 4, HP: 10, MP: 4, ATK: 6, DEF: 3, AGI: 6, weapon: 'oak_staff', sprite: 'acolyte', res: 0.25 },
  warden: { key: 'warden', name: 'Warden', cls: 'warden', profile: 'foot', MOV: 4, HP: 12, MP: 0, ATK: 9, DEF: 5, AGI: 5, weapon: 'spear', sprite: 'warden' },
  extractor: { key: 'extractor', name: 'Extractor', cls: 'extractor', profile: 'foot', MOV: 3, HP: 28, MP: 20, ATK: 11, DEF: 6, AGI: 5, weapon: 'ash_staff', sprite: 'extractor', res: 0.2, portrait: 'extractor' },
};

export const MAX_ITEMS = 4;
export const MAX_DEPLOY_COMPANIONS = 11;
