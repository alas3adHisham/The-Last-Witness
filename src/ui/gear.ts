// Equipment comparisons shown BEFORE equipping (camp, battle and chest pickups share this).
import { ITEMS } from '../sim/data';
import { type Unit, canEquip, totalAtk, defOf, attackRange, weaponOf, accessoryOf } from '../sim/units';

const rng = (a: [number, number]) => (a[0] === a[1] ? `${a[0]}` : `${a[0]}-${a[1]}`);

/** "ATK 9 → 10 (+1) • Range 1 → 2-3 • DEF 5 → 6" for equipping itemId on u (nothing is changed). */
export function compareText(u: Unit, itemId: string): string {
  const it = ITEMS[itemId];
  if (!it) return '';
  if (it.kind === 'accessory') {
    const cur = accessoryOf(u);
    return `Accessory: ${cur ? cur.name : 'none'} → ${it.name}. ${it.desc}`;
  }
  if (it.kind !== 'weapon') return it.desc;
  if (!canEquip(u, itemId)) return `${u.name} can't use ${it.weapon} weapons. ${it.desc}`;
  const probe: Unit = { ...u, items: [...u.items, itemId], equipped: u.items.length };
  const a0 = totalAtk(u), a1 = totalAtk(probe), d0 = defOf(u), d1 = defOf(probe);
  const r0 = attackRange(u), r1 = attackRange(probe);
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  const parts = [`ATK ${a0} → ${a1} (${sign(a1 - a0)})`, `Range ${rng(r0)} → ${rng(r1)}`];
  if (d1 !== d0) parts.push(`DEF ${d0} → ${d1}`);
  const w = weaponOf(u);
  return `${w ? w.name : 'Unarmed'} → ${it.name}: ${parts.join(' • ')}. ${it.desc}`;
}

export function slotTag(u: Unit, k: number): string {
  return k === u.equipped ? '[E] ' : k === u.accessory ? '[A] ' : '';
}
