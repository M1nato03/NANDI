/// <reference lib="dom" />
import { expect, test, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { openGames, openRemember, todaysBoard, BOARD_DONE } from './helpers/mind';

/**
 * This page's service worker: 'controlling' (activated and in control of the page), 'active:<state>' (active but not
 * both), 'waiting', 'installing', or 'none' (no registration, or one with no worker yet).
 */
const swState = (page: Page) => page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  const controller = Boolean(navigator.serviceWorker.controller);
  if (registration?.active) return registration.active.state === 'activated' && controller ? 'controlling' : `active:${registration.active.state}${controller ? '' : ', no controller'}`;
  return registration?.waiting ? 'waiting' : registration?.installing ? 'installing' : 'none';
});
/** Waits up to 30 s for an activated worker in control and returns the state reached (never serviceWorker.ready). */
async function swSettle(page: Page): Promise<string> {
  let state = 'none';
  await expect.poll(async () => (state = await swState(page)), { timeout: 30_000 }).toBe('controlling').catch(() => undefined);
  return state;
}
/** Opens the first course lesson and answers its guess, up to the test's first reload. */
async function startLesson(page: Page, scheme: 'light' | 'dark', testInfo: TestInfo) {
  await page.clock.setFixedTime(new Date('2026-10-11T12:00:00'));
  await page.emulateMedia({ colorScheme: scheme });
  await page.goto('/?e2e#grow/read/courses'); // spec 33: Courses sit in Read's Library
  await page.getByText('Courses', { exact: true }).click();
  await page.getByRole('button', { name: 'Start lesson', exact: true }).click();
  const lesson = page.locator('.mind-lesson');
  await expect(lesson.getByLabel('guess screen')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`lesson-guess-${scheme}.png`), fullPage: true });
  await lesson.locator('.mind-lesson-options button').first().click();
  await expect(lesson).toHaveAttribute('data-save-state', 'saved');
  await expect(lesson.getByText('Saved', { exact: true })).toBeVisible();
}
/** A spare phone opened by the recovery below, closed after its test, pass or fail. */
const spares: BrowserContext[] = [];
test.afterEach(async () => { await Promise.all(spares.splice(0).map(context => context.close())); });

for (const scheme of ['light', 'dark'] as const) {
  test(`course lesson, reviews, reload and stop in ${scheme}`, async ({ page: first, browser }, testInfo) => {
    test.setTimeout(180_000);
    let page = first;
    await startLesson(page, scheme, testInfo);
    // The offline reload below needs the service worker in control, so an activated worker must control the page
    // before the first reload. In CI 44012946384 (17 Nov) sw.js was still pending when the test reloaded; it never
    // answered and no second request came, so no worker took control for 60 s (the same wait failed in gate-hot
    // 31 Oct and gate-p19 15 Nov).
    let state = await swSettle(page);
    if (state === 'installing' || state === 'none') {
      // b2 17 Nov (policy): the worker's script never arrived, which is the test bed's, not the app's (phones don't
      // register it at all). One fresh phone redoes every step up to the first reload and the test goes on there,
      // noted as an 'sw-stall'; a second stall fails with both states. A worker that is waiting, or active without
      // control, is never recovered: that is an app fault and fails below.
      const stalled = state;
      testInfo.annotations.push({ type: 'sw-stall', description: stalled });
      const { baseURL, storageState, viewport, isMobile, hasTouch } = testInfo.project.use;
      const spare = await browser.newContext({ baseURL, storageState, viewport, isMobile, hasTouch });
      spares.push(spare);
      page = await spare.newPage();
      await startLesson(page, scheme, testInfo);
      state = await swSettle(page);
      if (state === 'installing' || state === 'none') throw new Error(`the service worker stalled twice: ${stalled}, then ${state}`);
    }
    expect(state, 'an activated service worker controls the page before the first reload').toBe('controlling');
    const lesson = page.locator('.mind-lesson');
    // b2 17 Nov: a reload under an active worker that never loads (seen once, 09:59) fails here in 30 s, by its own name.
    await page.reload({ timeout: 30_000 });
    await expect(lesson.getByLabel('guess screen')).toBeVisible();
    await expect(lesson.locator('.mind-lesson-options button').first()).toBeVisible();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 60_000 });
    await page.context().setOffline(true);
    await page.reload();
    await expect(lesson.getByLabel('guess screen')).toBeVisible();
    await page.context().setOffline(false);
    await lesson.getByRole('button', { name: /Sure · 90%/ }).click();
    const steps = [
      ['reveal', 'Continue'], ['source', 'Continue'], ['story', 'Continue'],
    ] as const;
    for (const [step, next] of steps) {
      await expect(lesson.getByLabel(`${step} screen`)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`lesson-${step}-${scheme}.png`), fullPage: true });
      await lesson.getByRole('button', { name: next }).click();
    }
    for (const step of ['transfer', 'why'] as const) {
      await expect(lesson.getByLabel(`${step} screen`)).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`lesson-${step}-${scheme}.png`), fullPage: true });
      await lesson.locator('.mind-lesson-options button').first().click();
      await lesson.getByRole('button', { name: 'Continue' }).click();
    }
    await expect(lesson.getByLabel('plan screen')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`lesson-plan-${scheme}.png`), fullPage: true });
    await lesson.getByRole('button', { name: 'Skip' }).click();
    await expect(lesson.getByLabel('done screen')).toBeVisible();
    await expect(lesson).toContainText('2 cards added to your deck');
    await page.screenshot({ path: testInfo.outputPath(`lesson-done-${scheme}.png`), fullPage: true });
    const controls = await lesson.evaluate(root => [...root.querySelectorAll<HTMLButtonElement>('button')].every(button => button.getBoundingClientRect().width >= 43.5 && button.getBoundingClientRect().height >= 43.5));
    expect(controls).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await lesson.getByRole('button', { name: 'Done' }).click();

    // a9 XS 1 (b2 17 Nov): the card says which lesson was done today, not "Complete for today.", and the other course's
    // lesson stays on offer (one lesson per course per day, spec 04).
    await page.goto('/?e2e#grow/read/courses');
    await page.getByText('Courses', { exact: true }).click();
    await expect(page.locator('.mind-old-lesson')).toContainText(/Done today: .+\./);
    await expect(page.locator('.mind-old-lesson')).not.toContainText('Complete for today');
    await expect(page.getByRole('button', { name: /^Start .+ lesson$/ })).toHaveCount(1);

    // Spec 571: the people-reading deck and reviews are on Remember.
    await openRemember(page);
    // The people-reading deck is opt-in; turning it on adds its cards to the reviews.
    await page.getByRole('button', { name: 'Turn on the deck' }).click();
    await expect(page.getByText('5 for today')).toBeVisible();
    await page.getByRole('button', { name: 'Review cards' }).click();
    const finished = page.getByRole('heading', { name: "That’s enough for today" });
    for (let i = 0; i < 20; i++) {
      const card = page.getByLabel('Review card');
      const reveal = card.getByRole('button', { name: 'Reveal answer' });
      const option = card.locator('.mind-lesson-options button').first();
      await expect(finished.or(reveal).or(option)).toBeVisible();
      if (await finished.isVisible()) break;
      await expect(card).toBeVisible();
      if (i === 0) await page.screenshot({ path: testInfo.outputPath(`review-recall-${scheme}.png`), fullPage: true });
      if (await card.getByRole('button', { name: 'Reveal answer' }).isVisible()) {
        await card.getByRole('button', { name: 'Reveal answer' }).click();
        await card.getByRole('button', { name: 'Got it' }).click();
      } else {
        const options = card.locator('.mind-lesson-options button');
        await expect(options.first()).toBeVisible();
        if (i === 3) await page.screenshot({ path: testInfo.outputPath(`review-item-${scheme}.png`), fullPage: true });
        await options.first().click();
        await card.getByRole('button', { name: 'Continue' }).click();
      }
    }
    await expect(page.getByRole('heading', { name: "That’s enough for today" })).toBeVisible();
    await page.getByRole('button', { name: 'Finish reviews' }).click();
    await openGames(page);
    await todaysBoard(page).click();
    await expect(page.locator('.mind-grid')).toBeVisible({ timeout: 30_000 });
    await page.waitForFunction(() => Boolean((window as Window & { __nandiMindTest?: unknown }).__nandiMindTest));
    await page.evaluate(() => (window as Window & { __nandiMindTest?: { solveKnownSolution: () => void } }).__nandiMindTest!.solveKnownSolution());
    await expect(page.getByLabel('Puzzle result')).toBeVisible();
    await expect(page.locator('.mind-board')).toHaveAttribute('data-save-state', 'saved');
    await page.getByRole('button', { name: 'Back to Play' }).click();
    // The first board can be the intro; if the daily board is still open, solve it too.
    await expect(todaysBoard(page)).toBeVisible();
    if (!BOARD_DONE.test(await todaysBoard(page).innerText())) {
      await todaysBoard(page).click();
      await expect(page.locator('.mind-grid')).toBeVisible({ timeout: 30_000 });
      await page.waitForFunction(() => Boolean((window as Window & { __nandiMindTest?: unknown }).__nandiMindTest));
      await page.evaluate(() => (window as Window & { __nandiMindTest?: { solveKnownSolution: () => void } }).__nandiMindTest!.solveKnownSolution());
      await expect(page.getByLabel('Puzzle result')).toBeVisible();
      await expect(page.locator('.mind-board')).toHaveAttribute('data-save-state', 'saved');
      await page.getByRole('button', { name: 'Back to Play' }).click();
    }
    await expect(page.getByRole('button', { name: /^(?:Open|Continue) the case$/ })).toBeVisible();
    await page.getByRole('button', { name: /^(?:Open|Continue) the case$/ }).click();
    await expect(page.getByRole('heading', { name: 'Who was where?' })).toBeVisible({ timeout: 30_000 });
    await page.waitForFunction(() => Boolean(window.__nandiCaseTest));
    await page.evaluate(() => window.__nandiCaseTest!.solveTodaysCase());
    await expect(page.getByRole('heading', { name: 'Case closed.' })).toBeVisible();
    await expect(page.locator('.mind-case')).toHaveAttribute('data-save-state', 'saved');
    await expect(page.locator('.mind-case').getByRole('status')).toHaveText('Saved.');
    await expect(page.locator('.mind-case').getByRole('status')).toBeVisible();
    await page.getByRole('button', { name: 'Back to Play' }).click();
    await expect(page.getByRole('button', { name: 'Done · see it again' })).toBeVisible();
    await expect(todaysBoard(page)).toContainText(BOARD_DONE);
    await page.screenshot({ path: testInfo.outputPath(`practice-status-${scheme}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
