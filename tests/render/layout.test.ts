import { describe, it, expect, beforeEach } from 'vitest';
import {
  clampScale,
  isNarrowViewport,
  layoutFor,
  MAX_SCALE,
  MIN_SCALE,
} from '@/render/familyChart';
import {
  initialMainId,
  LAST_MAIN_KEY,
  loadLastMainId,
  saveLastMainId,
} from '@/render/viewPrefs';

describe('layoutFor', () => {
  it('desktop: 3 generations up, 2 down, full cards, vertical', () => {
    const c = layoutFor(false);
    expect(c).toMatchObject({ orientation: 'vertical', ancestryDepth: 3, progenyDepth: 2, compact: false });
  });

  it('mobile: 2 up, 1 down, compact cards', () => {
    const c = layoutFor(true);
    expect(c).toMatchObject({ ancestryDepth: 2, progenyDepth: 1, compact: true });
  });
});

describe('clampScale', () => {
  it('never returns less than the legible minimum or more than the max', () => {
    expect(clampScale(0.018)).toBe(MIN_SCALE);
    expect(clampScale(0)).toBe(MIN_SCALE);
    expect(clampScale(1)).toBe(1);
    expect(clampScale(10)).toBe(MAX_SCALE);
  });
});

describe('isNarrowViewport', () => {
  it('uses a 600px breakpoint', () => {
    expect(isNarrowViewport(390)).toBe(true);
    expect(isNarrowViewport(599)).toBe(true);
    expect(isNarrowViewport(600)).toBe(false);
    expect(isNarrowViewport(1342)).toBe(false);
  });
});

describe('viewPrefs', () => {
  beforeEach(() => localStorage.clear());

  it('round-trips the last main id', () => {
    expect(loadLastMainId()).toBeNull();
    saveLastMainId('abc');
    expect(localStorage.getItem(LAST_MAIN_KEY)).toBe('abc');
    expect(loadLastMainId()).toBe('abc');
  });

  it('uses the last main id only if that person still exists', () => {
    saveLastMainId('gone');
    expect(initialMainId(new Set(['root', 'x']), 'root')).toBe('root');
    saveLastMainId('x');
    expect(initialMainId(new Set(['root', 'x']), 'root')).toBe('x');
  });
});
