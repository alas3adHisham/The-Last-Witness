import { describe, it, expect } from 'vitest';
import { TOWN_ROWS, TOWN_LEGEND, townNpcs, STEP_ORDER, SANCTUARY_SPOT, TOWN_START } from '../../src/content/town';
import { SCRIPTS } from '../../src/content/story';
import { newCampaign } from '../../src/sim/campaign';

const walk = (x: number, y: number) => !!TOWN_LEGEND[TOWN_ROWS[y]?.[x]]?.walk;
function reachable(from: [number, number], blocked: Set<string>) {
  const seen = new Set<string>([from.join(',')]);
  const q = [from];
  while (q.length) {
    const [x, y] = q.shift()!;
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const k = `${x + dx},${y + dy}`;
      if (seen.has(k) || blocked.has(k) || !walk(x + dx, y + dy)) continue;
      seen.add(k); q.push([x + dx, y + dy]);
    }
  }
  return seen;
}

describe('Bellford town map', () => {
  it('is a 24x16 grid of known tiles', () => {
    expect(TOWN_ROWS).toHaveLength(16);
    for (const r of TOWN_ROWS) { expect(r).toHaveLength(24); for (const ch of r) expect(TOWN_LEGEND[ch], ch).toBeTruthy(); }
  });
  it('every story location is reachable at every step, with NPCs standing where they stand', () => {
    for (const step of STEP_ORDER) {
      const c = newCampaign('Ada', 'female');
      c.step = step;
      c.roster.push({ ...c.roster[0], id: 'brann', key: 'brann', leader: false });
      const npcs = townNpcs(c);
      const blocked = new Set(npcs.map((n) => `${n.x},${n.y}`));
      for (const n of npcs) expect(walk(n.x, n.y), `${step}: ${n.id} on a walkable tile`).toBe(true);
      const r = reachable([TOWN_START.x, TOWN_START.y], blocked);
      expect(r.has(`${SANCTUARY_SPOT.x},${SANCTUARY_SPOT.y}`), `${step}: sanctuary`).toBe(true);
      expect(r.has('23,6') || r.has('23,7'), `${step}: east gate`).toBe(true);
      if (step !== 'town1') expect(r.has('12,3'), `${step}: town hall stairs`).toBe(true); // in town1 a guard blocks the hall on purpose
      expect(r.has('3,10'), `${step}: bakery counter`).toBe(true);
      // every NPC can be talked to from some reachable neighbouring tile
      for (const n of npcs) expect([[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dx, dy]) => r.has(`${n.x + dx},${n.y + dy}`)), `${step}: talk to ${n.id}`).toBe(true);
    }
  });
});

describe('chapter 1 script', () => {
  it('uses the exact first-contact exchange once, and every goto has a label', () => {
    const all = JSON.stringify(SCRIPTS);
    expect(all.split("Ten thousand years of imprisonment, and I've apparently been transferred to a smaller cell.").length - 1).toBe(1);
    for (const line of ['Who are you?', 'Someone who once loved your kind.', 'What happened?', 'Your kind.', 'Why should I believe you?', 'I never lie.']) expect(all).toContain(line);
    for (const [id, nodes] of Object.entries(SCRIPTS)) {
      const labels = new Set(nodes.filter((n) => 'label' in n).map((n) => (n as { label: string }).label));
      for (const n of nodes) if ('goto' in n) expect(labels.has((n as { goto: string }).goto), `${id} -> ${(n as { goto: string }).goto}`).toBe(true);
    }
  });
  it('ends on the doors designed to open from inside', () => {
    expect(JSON.stringify(SCRIPTS.end1)).toContain('designed to open from inside');
  });
});
