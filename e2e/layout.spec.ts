import { test, expect, type Page } from '@playwright/test';
import { buildWideTree } from './fixtures/wideTree';

// Layout acceptance tests (focus / overview / zoom clamp / mobile) against a
// synthetic 480-person, 7-generation tree. Backup is disabled (local only).

const TREE = buildWideTree();
const MIN_SCALE = 0.35;

async function resetAndImport(page: Page) {
  await page.goto('/');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        localStorage.clear();
        const req = indexedDB.deleteDatabase('family-tree');
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      }),
  );
  await page.reload();
  await page.locator('input[type=file][accept*=json]').setInputFiles({
    name: 'wide.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(TREE)),
  });
  await page.waitForSelector('.card_cont');
  // Fresh load with the data already stored, like a returning user.
  await page.reload();
  await page.waitForSelector('.card_cont');
  await settle(page);
}

/** Wait out the 600ms camera/card transitions. */
const settle = (page: Page) => page.waitForTimeout(1200);

interface Snapshot {
  cards: number;
  k: number;
  mode: string | undefined;
  svg: { left: number; top: number; right: number; bottom: number; width: number };
  main: { left: number; top: number; right: number; bottom: number; text: string } | null;
  overlaps: number;
  bbox: { width: number; height: number };
  scrollWidth: number;
  innerWidth: number;
}

function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const cont = document.querySelector<HTMLElement>('.tree-canvas')!;
    const svgR = document.querySelector('svg.main_svg')!.getBoundingClientRect();
    const rects = [...document.querySelectorAll('.card_cont .card')]
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .sort((a, b) => a.top - b.top);
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length && rects[j].top < rects[i].bottom - 0.5; j++) {
        if (rects[i].left < rects[j].right - 0.5 && rects[j].left < rects[i].right - 0.5) overlaps++;
      }
    }
    const xs = rects.flatMap((r) => [r.left, r.right]);
    const ys = rects.flatMap((r) => [r.top, r.bottom]);
    const mainEl = document.querySelector('.card.card-main');
    const m = mainEl?.getBoundingClientRect();
    return {
      cards: document.querySelectorAll('.card_cont').length,
      k: Number(cont.dataset.zoomK),
      mode: cont.dataset.viewMode,
      svg: { left: svgR.left, top: svgR.top, right: svgR.right, bottom: svgR.bottom, width: svgR.width },
      main: m
        ? { left: m.left, top: m.top, right: m.right, bottom: m.bottom, text: (mainEl as HTMLElement).innerText.trim() }
        : null,
      overlaps,
      bbox: { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) },
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
}

function expectMainInView(s: Snapshot) {
  expect(s.main).not.toBeNull();
  expect(s.main!.left).toBeGreaterThanOrEqual(s.svg.left);
  expect(s.main!.right).toBeLessThanOrEqual(s.svg.right);
  expect(s.main!.top).toBeGreaterThanOrEqual(s.svg.top);
  expect(s.main!.bottom).toBeLessThanOrEqual(s.svg.bottom);
}

/** Index of a non-main card that is fully on screen (safe to click). */
function onScreenCardIndex(page: Page): Promise<number> {
  return page.evaluate(() => {
    const svg = document.querySelector('svg.main_svg')!.getBoundingClientRect();
    return [...document.querySelectorAll('.card_cont .card')].findIndex((c) => {
      const r = c.getBoundingClientRect();
      return (
        !c.classList.contains('card-main') &&
        r.top > svg.top + 20 &&
        r.bottom < svg.bottom - 90 &&
        r.left > svg.left + 240 &&
        r.right < svg.right - 20
      );
    });
  });
}

test.describe('desktop 1342x898', () => {
  test.use({ viewport: { width: 1342, height: 898 } });

  test('focus on load, overview, pick, persist, zoom clamp', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    await resetAndImport(page);

    // Focus mode on load: readable, few cards, main centered at scale 1.
    const focus = await snapshot(page);
    expect(focus.mode).toBe('focus');
    expect(focus.cards).toBeLessThanOrEqual(60);
    expect(focus.k).toBe(1);
    expectMainInView(focus);
    await expect(page.getByText(/Enregistré sur cet appareil/)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('desktop-focus.png') });

    // Overview: everyone, horizontal, legible, no overlaps, pans vertically.
    await page.getByRole('button', { name: /Voir tout l’arbre/ }).click();
    await settle(page);
    const over = await snapshot(page);
    expect(over.mode).toBe('overview');
    expect(over.cards).toBe(TREE.persons.length);
    expect(over.k).toBeGreaterThanOrEqual(MIN_SCALE);
    expect(over.overlaps).toBe(0);
    expect(over.bbox.height).toBeGreaterThan(over.bbox.width);
    // Every generation column is on screen; the rest is a vertical pan away.
    expect(over.bbox.width).toBeLessThanOrEqual(over.svg.width);
    await expect(page.getByRole('button', { name: /Revenir à la vue/ })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('desktop-overview.png') });

    // Picking a card in overview returns to focus on that person.
    const idx = await onScreenCardIndex(page);
    expect(idx).toBeGreaterThanOrEqual(0);
    const picked = (await page.locator('.card_cont .card').nth(idx).innerText()).trim();
    await page.locator('.card_cont .card').nth(idx).click();
    await settle(page);
    const back = await snapshot(page);
    expect(back.mode).toBe('focus');
    expect(back.k).toBe(1);
    expect(back.main!.text).toContain(picked);
    expectMainInView(back);

    // Main person persists across reloads.
    await page.reload();
    await page.waitForSelector('.card_cont');
    await settle(page);
    const reloaded = await snapshot(page);
    expect(reloaded.main!.text).toContain(picked);
    expect(reloaded.k).toBe(1);

    // Zooming out hard never goes below the legible minimum.
    await page.mouse.move(600, 500);
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 800);
    await settle(page);
    const zoomed = await snapshot(page);
    expect(zoomed.k).toBeGreaterThanOrEqual(MIN_SCALE - 1e-9);

    expect(errors.filter((e) => /below MIN_SCALE/.test(e))).toEqual([]);
  });

  test('search selects a person and centers them at scale 1', async ({ page }) => {
    await resetAndImport(page);
    await page.getByPlaceholder(/Rechercher un nom/i).fill('G4-0-1');
    await page.getByRole('option', { name: /G4-0-1/ }).first().click();
    await settle(page);
    const s = await snapshot(page);
    expect(s.main!.text).toContain('G4-0-1');
    expect(s.k).toBe(1);
    expectMainInView(s);
  });
});

test.describe('mobile 390x844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('focus is readable with no page overflow; overview stays >= min scale', async ({ page }) => {
    await resetAndImport(page);
    const focus = await snapshot(page);
    expect(focus.mode).toBe('focus');
    expect(focus.k).toBe(1);
    expectMainInView(focus);
    expect(focus.scrollWidth).toBeLessThanOrEqual(focus.innerWidth);
    await page.screenshot({ path: test.info().outputPath('mobile-focus.png') });

    await page.getByRole('button', { name: /Voir tout l’arbre/ }).click();
    await settle(page);
    const over = await snapshot(page);
    expect(over.mode).toBe('overview');
    expect(over.k).toBeGreaterThanOrEqual(MIN_SCALE);
    expect(over.overlaps).toBe(0);
    expect(over.scrollWidth).toBeLessThanOrEqual(over.innerWidth);
    await page.screenshot({ path: test.info().outputPath('mobile-overview.png') });
  });
});
