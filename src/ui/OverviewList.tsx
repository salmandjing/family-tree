/**
 * OverviewList — the whole tree as an indented list (see render/outline).
 * Tapping a name returns to the chart, centered on that person.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTree } from '../app/TreeContext';
import { getPerson } from '../core/operations';
import { pickRoot } from '../render/adapter';
import { buildOutline, type OutlineFamily, type OutlineNode } from '../render/outline';
import type { FamilyTree, Person } from '../core/types';
import { displayName } from './format';
import { t } from '../i18n';

interface OverviewListProps {
  /** Person to highlight and scroll to when the list opens. */
  currentId?: string;
  onPick: (id: string) => void;
}

export function OverviewList({ currentId, onPick }: OverviewListProps) {
  const tree = useTree();
  const outline = useMemo(() => buildOutline(tree, pickRoot(tree)), [tree]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  // Bring the current person into view when the list opens.
  useEffect(() => {
    if (!currentId) return;
    const el = rootRef.current?.querySelector(`[data-person-id="${CSS.escape(currentId)}"]`);
    el?.scrollIntoView({ block: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="overview" ref={rootRef} data-testid="overview-list">
      <ul className="ov-list ov-root">
        {outline.map((n) => (
          <Node
            key={n.personId}
            node={n}
            tree={tree}
            currentId={currentId}
            collapsed={collapsed}
            onToggle={toggle}
            onPick={onPick}
          />
        ))}
      </ul>
    </div>
  );
}

interface NodeProps {
  node: OutlineNode;
  tree: FamilyTree;
  currentId?: string;
  collapsed: Set<string>;
  onToggle: (id: string) => void;
  onPick: (id: string) => void;
}

function Node({ node, tree, currentId, collapsed, onToggle, onPick }: NodeProps) {
  const person = getPerson(tree, node.personId);
  const childCount = node.families.reduce((n, f) => n + f.children.length, 0);
  const isCollapsed = collapsed.has(node.personId);
  // One family: show the partner on the person's row. Several (e.g. several
  // wives): one sub-row per partner, each with that union's children.
  const single = node.families.length === 1 ? node.families[0] : undefined;

  return (
    <li className="ov-item">
      <div className="ov-row">
        {childCount > 0 ? (
          <button
            className="ov-toggle"
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? t.overview.expand : t.overview.collapse}
            onClick={() => onToggle(node.personId)}
          >
            {isCollapsed ? '▸' : '▾'}
          </button>
        ) : (
          <span className="ov-toggle-spacer" />
        )}
        <Name person={person} currentId={currentId} onPick={onPick} />
        {single?.partnerId && (
          <>
            <span className="ov-amp" aria-hidden>
              &amp;
            </span>
            <Name person={getPerson(tree, single.partnerId)} currentId={currentId} onPick={onPick} />
          </>
        )}
        {isCollapsed && childCount > 0 && (
          <span className="ov-count">{t.overview.children(childCount)}</span>
        )}
      </div>

      {!isCollapsed && single && single.children.length > 0 && (
        <Children family={single} {...{ tree, currentId, collapsed, onToggle, onPick }} />
      )}

      {!isCollapsed && !single && node.families.length > 1 && (
        <ul className="ov-list ov-families">
          {node.families.map((f, i) => (
            <li key={f.partnerId ?? `solo-${i}`} className="ov-item">
              <div className="ov-row ov-family-row">
                <span className="ov-with">{t.overview.with}</span>
                {f.partnerId ? (
                  <Name person={getPerson(tree, f.partnerId)} currentId={currentId} onPick={onPick} />
                ) : (
                  <span className="ov-unknown">{t.person.unknownPartner}</span>
                )}
              </div>
              {f.children.length > 0 && (
                <Children family={f} nested {...{ tree, currentId, collapsed, onToggle, onPick }} />
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Children({
  family,
  nested = false,
  ...rest
}: { family: OutlineFamily; nested?: boolean } & Omit<NodeProps, 'node'>) {
  return (
    <ul className={nested ? 'ov-list ov-family-children' : 'ov-list'}>
      {family.children.map((c) => (
        <Node key={c.personId} node={c} {...rest} />
      ))}
    </ul>
  );
}

function Name({
  person,
  currentId,
  onPick,
}: {
  person: Person | undefined;
  currentId?: string;
  onPick: (id: string) => void;
}) {
  if (!person) return null;
  const sexClass = person.sex === 'M' ? 'ov-m' : person.sex === 'F' ? 'ov-f' : 'ov-u';
  return (
    <button
      className={`ov-name ${sexClass}${person.id === currentId ? ' ov-current' : ''}`}
      data-person-id={person.id}
      onClick={() => onPick(person.id)}
    >
      {displayName(person)}
    </button>
  );
}
