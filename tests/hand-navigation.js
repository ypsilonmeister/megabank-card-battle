'use strict';
// Optional UI smoke test (Playwright + Chromium); no runtime dependencies.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function check(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  try {
    await page.addInitScript(() => { Math.random = () => 0.0013455; }); // opening hand for seed 1346
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    const hand = page.locator('#my-hand');
    const cards = hand.getByRole('button');
    assert.equal(await cards.count(), 5);
    assert.equal(await page.locator('#end-turn').isEnabled(), true);
    if (width === 390) {
      // Selecting or dismissing the last card should not rebuild the hand and scroll back to the first.
      await cards.last().scrollIntoViewIfNeeded();
      const left = await hand.evaluate(el => el.scrollLeft);
      assert.ok(left > 0);
      await cards.last().click();
      assert.ok(Math.abs(left - await hand.evaluate(el => el.scrollLeft)) <= 1);
      await page.getByRole('button', { name: '閉じる', exact: true }).click();
      assert.ok(Math.abs(left - await hand.evaluate(el => el.scrollLeft)) <= 1);
      assert.ok(await cards.last().evaluate(el => document.activeElement === el));
    }
    const playable = hand.locator('button:not(.unplayable)').first();
    const blocked = hand.locator('button.unplayable').first();
    // A card can be inspected even when its action is not currently legal.
    await blocked.focus();
    await page.keyboard.press('Space');
    assert.equal(await blocked.getAttribute('aria-expanded'), 'true');
    assert.ok(await page.locator('#detail .d-play').first().isDisabled());
    assert.ok(await page.locator('#d-close').evaluate(el => document.activeElement === el));
    await page.keyboard.press('Escape');
    assert.equal(await blocked.getAttribute('aria-expanded'), 'false');
    assert.ok(await blocked.evaluate(el => document.activeElement === el));

    // Reach the hand by Tab from earlier controls and use an actual card via the keyboard.
    await page.locator('#log-btn').focus();
    await page.keyboard.press('Tab');
    assert.ok(await hand.evaluate(el => el.contains(document.activeElement)));
    const title = await playable.locator('.card-title').innerText();
    await playable.focus();
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('#detail .d-play').first().evaluate(el => document.activeElement === el));
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#detail.open').count(), 0);
    assert.ok(await hand.evaluate(el => el.contains(document.activeElement)));
    assert.ok((await page.locator('#log').textContent()).includes('あなた（旧行A派） が ' + title));
    console.log('hand navigation OK: ' + width + 'x' + height);
  } finally {
    await page.close();
  }
}
(async function () {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || undefined });
  try {
    await check(browser, 390, 844);
    await check(browser, 1363, 936);
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
