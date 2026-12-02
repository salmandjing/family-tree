/**
 * Deterministic synthetic tree shaped like a real large family: one couple at
 * the top, 7 generations, the widest generations ~180 people. Used by the
 * layout e2e test so it never needs real family data.
 */

interface P {
  id: string;
  name: { given: string; family: string; nicknames: string[] };
  sex: 'M' | 'F' | 'unknown';
  birth: { date: string | null; approx: boolean; place: string };
  death: { date: string | null; approx: boolean; place: string };
  living: boolean;
  notes: string;
  photos: string[];
  deletedAt: string | null;
}
interface U {
  id: string;
  partners: string[];
  status: 'married';
  children: { personId: string; relation: 'biological' }[];
}

/** kids[g] = children per couple in generation g; marry[g] = 1 in N gets married. */
const KIDS = [4, 5, 4, 4, 4, 2];
const MARRY = [1, 1, 2, 2, 2, 20];

export function buildWideTree() {
  let n = 0;
  const persons: P[] = [];
  const unions: U[] = [];
  const person = (given: string, sex: 'M' | 'F'): P => {
    const p: P = {
      id: `p${n++}`,
      name: { given, family: 'Exemple', nicknames: [] },
      sex,
      birth: { date: null, approx: false, place: '' },
      death: { date: null, approx: false, place: '' },
      living: true,
      notes: '',
      photos: [],
      deletedAt: null,
    };
    persons.push(p);
    return p;
  };

  let gen: P[] = [person('Ancetre', 'M')];
  for (let g = 0; g < KIDS.length; g++) {
    const next: P[] = [];
    gen.forEach((p, i) => {
      if (i % MARRY[g] !== 0) return;
      const spouse = person(`Conjoint ${g}-${i}`, p.sex === 'M' ? 'F' : 'M');
      const kids: P[] = [];
      for (let k = 0; k < KIDS[g]; k++) kids.push(person(`G${g + 1}-${i}-${k}`, k % 2 ? 'F' : 'M'));
      unions.push({
        id: `u${n++}`,
        partners: [p.id, spouse.id],
        status: 'married',
        children: kids.map((c) => ({ personId: c.id, relation: 'biological' })),
      });
      next.push(...kids);
    });
    gen = next;
  }

  return {
    schemaVersion: 1,
    revision: 1,
    deviceId: 'e2e-wide',
    savedAt: '2026-12-01T00:00:00.000Z',
    persons,
    unions,
    photos: [],
  };
}
