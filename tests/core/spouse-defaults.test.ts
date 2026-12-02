import { describe, it, expect } from 'vitest';
import { createEmptyTree } from '@/core/factories';
import { addPerson, getPerson } from '@/core/operations';
import {
  addChild,
  addParent,
  addSpouse,
  childIds,
  parentIds,
  soloUnions,
  spouseIds,
} from '@/core/relationships';

const tree = () => createEmptyTree('d');

describe('addSpouse sex default', () => {
  it('defaults a woman’s new spouse to M', () => {
    const w = addPerson(tree(), { given: 'Therese', sex: 'F' });
    const s = addSpouse(w.tree, w.person.id, { given: '' });
    expect(getPerson(s.tree, s.person.id)!.sex).toBe('M');
  });

  it('defaults a man’s new spouse to F', () => {
    const m = addPerson(tree(), { given: 'Jean', sex: 'M' });
    const s = addSpouse(m.tree, m.person.id);
    expect(getPerson(s.tree, s.person.id)!.sex).toBe('F');
  });

  it('leaves sex unknown when the person’s sex is unknown', () => {
    const p = addPerson(tree(), { given: 'X' });
    const s = addSpouse(p.tree, p.person.id);
    expect(getPerson(s.tree, s.person.id)!.sex).toBe('unknown');
  });

  it('keeps an explicit sex from the caller', () => {
    const w = addPerson(tree(), { sex: 'F' });
    const s = addSpouse(w.tree, w.person.id, { sex: 'unknown' });
    expect(getPerson(s.tree, s.person.id)!.sex).toBe('unknown');
  });
});

describe('addParent sex default', () => {
  it('the second parent defaults to the opposite of the first', () => {
    const c = addPerson(tree(), { given: 'Child' });
    const mom = addParent(c.tree, c.person.id, { given: 'Mom', sex: 'F' });
    const dad = addParent(mom.tree, c.person.id, { given: 'Dad' });
    expect(getPerson(dad.tree, dad.person.id)!.sex).toBe('M');
    expect(dad.union.id).toBe(mom.union.id);
  });

  it('the first parent stays unknown', () => {
    const c = addPerson(tree(), { given: 'Child' });
    const p = addParent(c.tree, c.person.id);
    expect(getPerson(p.tree, p.person.id)!.sex).toBe('unknown');
  });
});

describe('addSpouse joining a solo union', () => {
  function singleParentWithKids() {
    const dad = addPerson(tree(), { given: 'Donon', sex: 'M' });
    const k1 = addChild(dad.tree, dad.person.id, { given: 'K1' });
    const k2 = addChild(k1.tree, dad.person.id, { given: 'K2' });
    return { t: k2.tree, dadId: dad.person.id, unionId: k1.union.id, kids: [k1.person.id, k2.person.id] };
  }

  it('without joinUnionId, kids stay with one parent (separate couple)', () => {
    const { t, dadId, kids } = singleParentWithKids();
    const s = addSpouse(t, dadId, { given: 'Anne' });
    expect(s.tree.unions).toHaveLength(2);
    expect(parentIds(s.tree, kids[0])).toEqual([dadId]);
  });

  it('with joinUnionId, the new spouse becomes the kids’ other parent', () => {
    const { t, dadId, unionId, kids } = singleParentWithKids();
    const s = addSpouse(t, dadId, { given: 'Anne' }, 'married', undefined, {
      joinUnionId: unionId,
    });
    expect(s.tree.unions).toHaveLength(1);
    expect(s.union.id).toBe(unionId);
    expect(s.union.status).toBe('married');
    for (const k of kids) {
      expect(parentIds(s.tree, k).sort()).toEqual([dadId, s.person.id].sort());
    }
    expect(childIds(s.tree, s.person.id).sort()).toEqual([...kids].sort());
    expect(soloUnions(s.tree, dadId)).toHaveLength(0);
  });

  it('rejects joining a union that is not this person’s solo union', () => {
    const a = addPerson(tree(), { given: 'A' });
    const w = addSpouse(a.tree, a.person.id, { given: 'W' });
    expect(() =>
      addSpouse(w.tree, a.person.id, {}, 'married', undefined, { joinUnionId: w.union.id }),
    ).toThrow(/not a solo union/);
  });

  it('reuses an empty solo union automatically instead of leaving it behind', () => {
    const p = addPerson(tree(), { given: 'Armond', sex: 'M' });
    const kid = addChild(p.tree, p.person.id, { given: 'Gone' });
    // Simulate a child that was removed, leaving an empty solo union.
    const emptied = {
      ...kid.tree,
      unions: kid.tree.unions.map((u) => ({ ...u, children: [] })),
    };
    const s = addSpouse(emptied, p.person.id, { given: 'W' });
    expect(s.tree.unions).toHaveLength(1);
    expect(spouseIds(s.tree, p.person.id)).toEqual([s.person.id]);
  });

  it('polygamy still works: a second spouse gets a new union', () => {
    const dad = addPerson(tree(), { given: 'Eloi', sex: 'M' });
    const w1 = addSpouse(dad.tree, dad.person.id, { given: 'W1' });
    const w2 = addSpouse(w1.tree, dad.person.id, { given: 'W2' });
    expect(w2.tree.unions).toHaveLength(2);
    expect(spouseIds(w2.tree, dad.person.id)).toHaveLength(2);
  });
});
