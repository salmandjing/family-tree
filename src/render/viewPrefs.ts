/**
 * Per-device view preferences (not part of the tree data, never synced).
 * localStorage can be unavailable (private mode, quota), so every access is
 * guarded and failures are silent: losing the last-viewed person is harmless.
 */

export const LAST_MAIN_KEY = 'familytree.lastMainId';

export function loadLastMainId(): string | null {
  try {
    return window.localStorage.getItem(LAST_MAIN_KEY);
  } catch {
    return null;
  }
}

export function saveLastMainId(id: string): void {
  try {
    window.localStorage.setItem(LAST_MAIN_KEY, id);
  } catch {
    /* ignore */
  }
}

/** The person to center on at load: last viewed if still present, else `fallback`. */
export function initialMainId(
  activeIds: ReadonlySet<string>,
  fallback: string | undefined,
): string | undefined {
  const last = loadLastMainId();
  return last && activeIds.has(last) ? last : fallback;
}
