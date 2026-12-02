/**
 * Whole-tree outline: the family as a nested list (like a file tree) instead
 * of a chart. Each person is listed once as a child under their parents, with
 * their partners on the same row and their children indented beneath.
 *
 * A chart puts each parent halfway down all of their descendants, so in a big
 * family the early generations float in screens of empty lines. An outline is
 * dense, reads at any width, and scrolls naturally.
 */

import type { FamilyTree } from '../core/types';
import { activePersons } from '../core/operations';
import { parentIds } from '../core/relationships';

export interface OutlineFamily {
  /** Other partner in this union (absent for a single-parent union). */
  partnerId?: string;
  children: OutlineNode[];
}

export interface OutlineNode {
  personId: string;
  depth: number;
  families: OutlineFamily[];
}

/**
 * Build the outline. `rootId` (usually the top ancestor) comes first; any
 * other person with no parents who isn't already listed starts their own
 * section, so everyone appears. A person already placed as someone's child is
 * not placed again (guards against cycles and double listing).
 */
export function buildOutline(tree: FamilyTree, rootId?: string): OutlineNode[] {
  const active = activePersons(tree);
  const activeIds = new Set(active.map((p) => p.id));
  const placed = new Set<string>();
  const shownAsPartner = new Set<string>();

  const unionsOf = new Map<string, FamilyTree['unions']>();
  for (const u of tree.unions) {
    for (const pid of u.partners) {
      if (!unionsOf.has(pid)) unionsOf.set(pid, []);
      unionsOf.get(pid)!.push(u);
    }
  }

  function visit(personId: string, depth: number): OutlineNode {
    placed.add(personId);
    const families: OutlineFamily[] = [];
    for (const u of unionsOf.get(personId) ?? []) {
      const partnerId = u.partners.find((p) => p !== personId && activeIds.has(p));
      const kids = u.children
        .map((c) => c.personId)
        .filter((id) => activeIds.has(id) && !placed.has(id));
      if (!partnerId && kids.length === 0) continue;
      if (partnerId) shownAsPartner.add(partnerId);
      // Mark kids placed before recursing so a child reachable twice (e.g.
      // listed in two unions) appears once, under the first.
      kids.forEach((id) => placed.add(id));
      families.push({
        partnerId,
        children: kids.map((id) => visit(id, depth + 1)),
      });
    }
    return { personId, depth, families };
  }

  const roots: OutlineNode[] = [];
  const start = rootId && activeIds.has(rootId) ? [rootId] : [];
  const parentless = active
    .filter((p) => parentIds(tree, p.id).every((pid) => !activeIds.has(pid)))
    .map((p) => p.id);

  for (const id of [...start, ...parentless]) {
    if (placed.has(id)) continue;
    // A parentless spouse already shown next to their partner, with no other
    // family of their own, doesn't need a section of their own.
    const ownFamilies = (unionsOf.get(id) ?? []).filter((u) =>
      u.children.some((c) => activeIds.has(c.personId) && !placed.has(c.personId)),
    );
    if (id !== rootId && shownAsPartner.has(id) && ownFamilies.length === 0) continue;
    roots.push(visit(id, 0));
  }

  // Anyone still missing (only possible with odd data, e.g. a cycle with no
  // parentless entry point) gets listed at the end so nobody is hidden.
  for (const p of active) {
    if (!placed.has(p.id) && !shownAsPartner.has(p.id)) roots.push(visit(p.id, 0));
  }
  return roots;
}

/** Every person id the outline shows (as a row or as a partner on a row). */
export function outlinePersonIds(nodes: OutlineNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (n: OutlineNode) => {
    ids.add(n.personId);
    for (const f of n.families) {
      if (f.partnerId) ids.add(f.partnerId);
      f.children.forEach(walk);
    }
  };
  nodes.forEach(walk);
  return ids;
}
