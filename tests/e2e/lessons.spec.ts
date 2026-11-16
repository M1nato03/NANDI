/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import { openGames, openRemember, todaysBoard, BOARD_DONE } from './helpers/mind';

for (const scheme of ['light', 'dark'] as const) {
  test(`course lesson, reviews, reload and stop in ${scheme}`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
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
    await page.reload();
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
