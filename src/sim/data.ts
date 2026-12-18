// Static game data: classes, growth, items, spells. Pure data, no rendering.
import battle from '../content/battle.json';
import ch2Enemies from '../content/ch2/enemies.json';
import type { MoveProfile } from './terrain';

export type WeaponType = 'sword' | 'bow' | 'staff' | 'spear' | 'lance' | 'fists' | 'dagger' | 'axe' | 'talon' | 'hammer' | 'whip'
  // enemy-only natural or improvised weapons (never lootable, never equipable by the party)
  | 'fangs' | 'torch';
/** Weapon families anyone can physically wield. The leader may use every one of these. */
export const PHYSICAL_FAMILIES: WeaponType[] = ['sword', 'bow', 'staff', 'spear', 'lance', 'fists', 'dagger', 'axe', 'talon', 'hammer', 'whip'];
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
  // Chapter 2 recruits
  fordscout: { id: 'fordscout', name: 'Ford Scout', promotedName: 'River Warden', weapons: ['dagger'], growth: { maxHp: 1.6, maxMp: 0, atk: 1.2, def: 0.8, agi: 1.5 }, movBonusPromoted: 1 },
  fieldmedic: {
    id: 'fieldmedic', name: 'Field Medic', promotedName: 'Surgeon', weapons: ['staff'], growth: { maxHp: 1.4, maxMp: 1.8, atk: 0.8, def: 0.8, agi: 1.0 },
    spells: [{ id: 'mend', rank: 1, level: 1 }, { id: 'mend', rank: 2, level: 5 }],
  },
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
  hound: { id: 'hound', name: 'Imperial Hound', promotedName: 'Imperial Hound', weapons: ['fangs'], growth: { maxHp: 1.5, maxMp: 0, atk: 1, def: 0.5, agi: 1.2 } },
  ironguard: { id: 'ironguard', name: 'Imperial Guard', promotedName: 'Imperial Guard', weapons: ['axe'], growth: { maxHp: 2.4, maxMp: 0, atk: 1, def: 1.4, agi: 0.4 } },
  medic: {
    id: 'medic', name: 'Imperial Medic', promotedName: 'Imperial Medic', weapons: ['staff'], growth: { maxHp: 1.4, maxMp: 1.2, atk: 0.8, def: 0.6, agi: 0.8 },
    spells: [{ id: 'mend', rank: 1, level: 1 }],
  },
  sapper: { id: 'sapper', name: 'Imperial Sapper', promotedName: 'Imperial Sapper', weapons: ['torch'], growth: { maxHp: 1.6, maxMp: 0, atk: 1, def: 0.7, agi: 0.8 } },
  witch: {
    id: 'witch', name: 'Order Witch', promotedName: 'Order Witch', weapons: ['staff'], growth: { maxHp: 1.3, maxMp: 1.5, atk: 0.8, def: 0.5, agi: 0.9 },
    spells: [{ id: 'ember', rank: 1, level: 1 }, { id: 'ember', rank: 2, level: 1 }],
  },
  captain: { id: 'captain', name: 'Imperial Captain', promotedName: 'Imperial Captain', weapons: ['spear'], growth: { maxHp: 2.2, maxMp: 0, atk: 1.1, def: 1.2, agi: 0.7 } },
  extractor: { id: 'extractor', name: 'The Extractor', promotedName: 'The Extractor', weapons: ['staff'], growth: { maxHp: 3, maxMp: 2, atk: 1.3, def: 1.2, agi: 0.8 } },
};

/** Promotion multiplies growth and unlocks advanced equipment. */
export const PROMOTED_GROWTH = 1.35;
export const PROMOTION_MIN_LEVEL = 10;
export const PROMOTION_MAX_LEVEL = 20;

export type ItemKind = 'weapon' | 'consumable' | 'key' | 'accessory';
/** Coded weapon/accessory effects (see sim/effects.ts). */
export type EffectId = 'charge' | 'flank' | 'gap' | 'armorbreak' | 'oarheal' | 'pull' | 'exposed' | 'guarddef'
  | 'waders' | 'locket' | 'match';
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
  /** Needs a promoted class to equip (companions only; the leader ignores this). */
  advanced?: boolean;
  effect?: EffectId;
  /** One of a kind: found once per save, never duplicated, offered by the salvage stall if missed. */
  unique?: boolean;
  /** Enemy-only weapon: cannot be equipped by the party or looted. */
  enemyOnly?: boolean;
  /** Story prop: carried for the plot, never a weapon (kept apart from the equipment system). */
  prop?: boolean;
  /** Can be moved to camp storage but never sold or thrown away. */
  keepsake?: boolean;
  /** forge temper applied (+1 ATK); the base item's id */
  temperOf?: string;
}

export const ITEMS: Record<string, ItemDef> = {
  bronze_sword: { id: 'bronze_sword', name: 'Bronze Sword', kind: 'weapon', weapon: 'sword', atk: 3, rangeMin: 1, rangeMax: 1, price: 40, desc: 'A market-stall blade. ATK +3.', keepsake: true },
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
  // Chapter 2 finds (ATK = starter sword 3 + the brief's signed difference)
  reedbow: { id: 'reedbow', name: 'Reedbow', kind: 'weapon', weapon: 'bow', atk: 3, rangeMin: 2, rangeMax: 3, price: 80, unique: true, desc: 'Range 2-3. No adjacent shots. Unlimited ordinary arrows. Shoots across water. ATK +3.' },
  tollkeeper: { id: 'tollkeeper', name: 'Tollkeeper', kind: 'weapon', weapon: 'lance', atk: 4, rangeMin: 1, rangeMax: 1, price: 90, unique: true, effect: 'charge', desc: 'Lance. +2 ATK after moving at least 3 tiles from where the turn began. ATK +4.' },
  lockpick: { id: 'lockpick', name: 'Lockpick', kind: 'weapon', weapon: 'dagger', atk: 2, rangeMin: 1, rangeMax: 1, price: 70, unique: true, effect: 'flank', desc: 'Dagger. +3 ATK when another ally stands next to the target. ATK +2.' },
  sounding_rod: { id: 'sounding_rod', name: 'Sounding Rod', kind: 'weapon', weapon: 'spear', atk: 3, rangeMin: 1, rangeMax: 2, price: 80, unique: true, effect: 'gap', desc: 'Spear. Reaches 1-2 tiles and strikes across a gap of water or wall. ATK +3.' },
  millstone: { id: 'millstone', name: 'Millstone', kind: 'weapon', weapon: 'hammer', atk: 4, rangeMin: 1, rangeMax: 1, price: 90, unique: true, effect: 'armorbreak', desc: 'Hammer. Ignores 2 DEF against armored foes. ATK +4.' },
  ash_oar: { id: 'ash_oar', name: 'Ash Oar', kind: 'weapon', weapon: 'staff', atk: 3, rangeMin: 1, rangeMax: 1, price: 80, unique: true, effect: 'oarheal', desc: 'Staff. After a hit, the most hurt adjacent ally recovers 2 HP. Grants no spells. ATK +3.' },
  bell_rope: { id: 'bell_rope', name: 'Bell Rope', kind: 'weapon', weapon: 'whip', atk: 2, rangeMin: 2, rangeMax: 2, price: 80, unique: true, effect: 'pull', desc: 'Whip. Range 2 only. On a hit, pulls a straight-line target 1 tile closer if the tile is free. Never bosses. ATK +2.' },
  breaker: { id: 'breaker', name: 'Breaker', kind: 'weapon', weapon: 'axe', atk: 5, rangeMin: 1, rangeMax: 1, price: 100, unique: true, effect: 'exposed', desc: 'Axe. After attacking, your DEF is -2 until your next turn. ATK +5.' },
  second_thought: { id: 'second_thought', name: 'Second Thought', kind: 'weapon', weapon: 'sword', atk: 4, rangeMin: 1, rangeMax: 1, price: 110, unique: true, effect: 'guarddef', desc: 'Sword. +1 DEF while equipped. ATK +4.' },
  waders: { id: 'waders', name: 'Waders', kind: 'accessory', price: 60, unique: true, effect: 'waders', desc: 'Accessory. Entering a ford costs 1 movement if you could cross it anyway.' },
  brass_locket: { id: 'brass_locket', name: 'Brass Locket', kind: 'accessory', price: 60, unique: true, effect: 'locket', desc: 'Accessory. Damaging spells hit you for 2 less (at least 1).' },
  dry_match: { id: 'dry_match', name: 'Dry Match', kind: 'accessory', price: 60, unique: true, effect: 'match', desc: 'Accessory. Once per battle, survive one lethal blow with 1 HP.' },
  plain_knife: { id: 'plain_knife', name: 'Plain Knife', kind: 'weapon', weapon: 'dagger', atk: 2, rangeMin: 1, rangeMax: 1, price: 20, desc: 'Mara\'s knife. ATK +2.' },
  plain_staff: { id: 'plain_staff', name: 'Plain Staff', kind: 'weapon', weapon: 'staff', atk: 2, rangeMin: 1, rangeMax: 1, price: 20, desc: 'An infirmary walking staff. ATK +2.' },
  // enemy-only weapons
  pike_pole: { id: 'pike_pole', name: 'Pike', kind: 'weapon', weapon: 'spear', atk: 4, rangeMin: 1, rangeMax: 2, price: 0, enemyOnly: true, desc: 'Reaches 1-2 tiles.' },
  fangs: { id: 'fangs', name: 'Fangs', kind: 'weapon', weapon: 'fangs', atk: 3, rangeMin: 1, rangeMax: 1, price: 0, enemyOnly: true, desc: 'Teeth.' },
  guard_axe: { id: 'guard_axe', name: 'Guard Axe', kind: 'weapon', weapon: 'axe', atk: 4, rangeMin: 1, rangeMax: 1, price: 0, enemyOnly: true, desc: 'Heavy and dull.' },
  torch: { id: 'torch', name: 'Torch', kind: 'weapon', weapon: 'torch', atk: 3, rangeMin: 1, rangeMax: 1, price: 0, enemyOnly: true, desc: 'For the grain stores.' },
  officer_spear: { id: 'officer_spear', name: 'Officer Spear', kind: 'weapon', weapon: 'spear', atk: 4, rangeMin: 1, rangeMax: 2, price: 0, enemyOnly: true, desc: 'Reaches 1-2 tiles.' },
  sluice_hook: { id: 'sluice_hook', name: 'Sluice Hook', kind: 'weapon', weapon: 'spear', atk: 5, rangeMin: 1, rangeMax: 2, price: 0, enemyOnly: true, desc: 'A long iron hook for the floodgates.' },
  field_tonic: { id: 'field_tonic', name: 'Field Tonic', kind: 'consumable', heal: 12, price: 20, desc: 'From the north infirmary. Restores 12 HP.' },
  herb: { id: 'herb', name: 'Healing Herb', kind: 'consumable', heal: 10, price: 10, desc: 'Restores 10 HP.' },
  hot_parcel: { id: 'hot_parcel', name: 'Hot Parcel', kind: 'consumable', heal: 6, price: 6, desc: 'Breakfast from the Bellford bakery. Still warm. Restores 6 HP.' },
  retreat_horn: { id: 'retreat_horn', name: 'Retreat Horn', kind: 'key', price: 0, desc: 'Blow it to withdraw the whole group to the sanctuary. Keeps your gold. Reusable.', bound: true },
};

const BASE_ITEMS = ITEMS;
/**
 * Tempered weapons are stored as "<id>+1" so the save keeps the exact item. Lookups of a tempered id
 * resolve to the base item with +1 ATK; nothing else changes.
 */
export const TEMPER = '+1';
export function itemDef(id: string): ItemDef | undefined {
  const own = (k: string) => (Object.prototype.hasOwnProperty.call(BASE_ITEMS, k) ? BASE_ITEMS[k] : undefined);
  if (own(id)) return own(id);
  if (id && id.endsWith(TEMPER)) {
    const base = own(id.slice(0, -TEMPER.length));
    if (!base || base.kind !== 'weapon' || base.enemyOnly) return undefined;
    const t: ItemDef = { ...base, id, name: `${base.name} +1`, atk: (base.atk || 0) + 1, temperOf: base.id, desc: `${base.desc} Forge-tempered: +1 ATK.`, price: base.price };
    return t;
  }
  return undefined;
}
// Index tempered ids transparently: ITEMS['reedbow+1'] works everywhere ITEMS[id] is used.
Object.setPrototypeOf(ITEMS, new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? itemDef(k) : undefined) }));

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
  armored?: boolean;
  traits?: string[];
  /** starting level (stats above are already at this level) */
  level?: number;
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

// Chapter 2 enemies, adapted from content/ch2/enemies.json. ATK in the JSON is the total including the weapon.
const C2_ENEMY: Record<string, { cls: string; weapon: string; profile: MoveProfile; name: string; MP?: number; armored?: boolean }> = {
  pike: { cls: 'spearman', weapon: 'pike_pole', profile: 'foot', name: 'Pikeman' },
  hound: { cls: 'hound', weapon: 'fangs', profile: 'light', name: 'Hound' },
  archer: { cls: 'archer', weapon: 'longbow', profile: 'foot', name: 'Archer' },
  guard: { cls: 'ironguard', weapon: 'guard_axe', profile: 'heavy', name: 'Guard', armored: true },
  medic: { cls: 'medic', weapon: 'oak_staff', profile: 'foot', name: 'Medic', MP: 8 },
  sapper: { cls: 'sapper', weapon: 'torch', profile: 'foot', name: 'Sapper' },
  witch: { cls: 'witch', weapon: 'oak_staff', profile: 'foot', name: 'Witch', MP: 8 },
  captain: { cls: 'captain', weapon: 'officer_spear', profile: 'foot', name: 'Captain', armored: true },
  warden: { cls: 'warden', weapon: 'sluice_hook', profile: 'foot', name: 'Warden Olt', armored: true },
};
for (const [k, e] of Object.entries(ch2Enemies as Record<string, Record<string, number>>)) {
  const m = C2_ENEMY[k];
  const w = ITEMS[m.weapon];
  if (w.rangeMin !== e.minRange || w.rangeMax !== e.maxRange) throw new Error(`ch2 range mismatch for ${k}`);
  ENEMIES['c2_' + k] = {
    key: 'c2_' + k, name: m.name, cls: m.cls, profile: m.profile, MOV: e.MOV, HP: e.HP, MP: m.MP || 0, ATK: e.ATK, DEF: e.DEF, AGI: e.AGI,
    weapon: m.weapon, sprite: 'c2_' + k, armored: m.armored, portrait: k === 'warden' ? 'olt' : k === 'captain' ? 'captain' : undefined,
  };
}

/** Chapter 2 recruits (not in battle.json). Stats are at their joining level. */
export const RECRUITS: Record<string, UnitTemplate> = {
  mara: { key: 'mara', name: 'Mara', cls: 'fordscout', profile: 'ford', MOV: 6, HP: 16, MP: 0, ATK: 11, DEF: 6, AGI: 13, weapon: 'plain_knife', sprite: 'mara', portrait: 'mara', level: 4, traits: ['fordFree'] },
  edda: { key: 'edda', name: 'Edda', cls: 'fieldmedic', profile: 'light', MOV: 5, HP: 14, MP: 12, ATK: 8, DEF: 5, AGI: 9, weapon: 'plain_staff', sprite: 'edda', portrait: 'edda', level: 5, traits: ['cleanse'] },
};

export const MAX_ITEMS = 4;
export const MAX_DEPLOY_COMPANIONS = 11;
