import { describe, it, expect } from 'vitest';
import { createEmptyTree } from '@/core/factories';
import { addPerson } from '@/core/operations';
import { addChild, addParent, addSpouse } from '@/core/relationships';
import { buildOutline, outlinePersonIds } from '@/render/outline';

function family() {
  // Grandpa & Grandma -> Dad (married to Mom, whose own parents are in the tree)
  // Dad & Mom -> Kid1, Kid2. Grandpa also has a second wife with a child.
  let t = createEmptyTree('d');
  const gp = addPerson(t, { given: 'Grandpa', sex: 'M' }); t = gp.tree;
  const gm = addSpouse(t, gp.person.id, { given: 'Grandma' }); t = gm.tree;
  const dad = addChild(t, gp.person.id, { given: 'Dad', sex: 'M' }, { unionId: gm.union.id }); t = dad.tree;
  const w2 = addSpouse(t, gp.person.id, { given: 'Wife2' }); t = w2.tree;
  const half = addChild(t, gp.person.id, { given: 'Half' }, { unionId: w2.union.id }); t = half.tree;
  const mom = addSpouse(t, dad.person.id, { given: 'Mom' }); t = mom.tree;
  const momDad = addParent(t, mom.person.id, { given: 'MomDad', sex: 'M' }); t = momDad.tree;
  const k1 = addChild(t, dad.person.id, { given: 'Kid1' }, { unionId: mom.union.id }); t = k1.tree;
  const k2 = addChild(t, dad.person.id, { given: 'Kid2' }, { unionId: mom.union.id }); t = k2.tree;
  return { t, gp, gm, dad, w2, half, mom, momDad, k1, k2 };
}

describe('buildOutline', () => {
  it('lists everyone, starting from the root', () => {
    const f = family();
    const o = buildOutline(f.t, f.gp.person.id);
    expect(o[0].personId).toBe(f.gp.person.id);
    expect(outlinePersonIds(o).size).toBe(f.t.persons.length);
  });

  it('nests children under the right union, partners on the row', () => {
    const f = family();
    const [root] = buildOutline(f.t, f.gp.person.id);
    expect(root.families.map((x) => x.partnerId)).toEqual([f.gm.person.id, f.w2.person.id]);
    const dadNode = root.families[0].children[0];
    expect(dadNode.personId).toBe(f.dad.person.id);
    expect(dadNode.depth).toBe(1);
    expect(dadNode.families[0].partnerId).toBe(f.mom.person.id);
    expect(dadNode.families[0].children.map((c) => c.personId)).toEqual([f.k1.person.id, f.k2.person.id]);
    expect(root.families[1].children.map((c) => c.personId)).toEqual([f.half.person.id]);
  });

  it('a spouse’s own parents get their own section (with the spouse as their child)', () => {
    const f = family();
    const o = buildOutline(f.t, f.gp.person.id);
    const section = o.find((n) => n.personId === f.momDad.person.id);
    expect(section).toBeDefined();
    expect(section!.families[0].children[0].personId).toBe(f.mom.person.id);
  });

  it('a parentless spouse with no other family does not get a section', () => {
    const f = family();
    const o = buildOutline(f.t, f.gp.person.id);
    expect(o.some((n) => n.personId === f.gm.person.id)).toBe(false);
    expect(o.some((n) => n.personId === f.w2.person.id)).toBe(false);
  });

  it('skips deleted people', () => {
    const f = family();
    const t = {
      ...f.t,
      persons: f.t.persons.map((p) =>
        p.id === f.k2.person.id ? { ...p, deletedAt: '2026-01-01T00:00:00.000Z' } : p,
      ),
    };
    expect(outlinePersonIds(buildOutline(t, f.gp.person.id)).has(f.k2.person.id)).toBe(false);
  });
});
