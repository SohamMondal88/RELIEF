// Journey: emergency actions on a phone (Issue #121). Written to be run with Playwright; see docs/MOBILE_EMERGENCY_ACCESS.md.
// Checks geometry the node tests cannot: the Emergency SOS button is on screen, nothing floats over another
// control, the offline notice does not cover the header, and one tap opens the SOS dialog once.
const { test, expect } = require('./fixtures');
const { openHome } = require('./helpers');

const PHONES = [
  { name: '320 x 568 (small phone)', width: 320, height: 568 },
  { name: '375 x 667', width: 375, height: 667 },
  { name: '412 x 915 (large phone)', width: 412, height: 915 }
];

const overlap = (a, b) => !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

for (const phone of PHONES) {
  test.describe(`emergency access at ${phone.name}`, () => {
    test.use({ viewport: { width: phone.width, height: phone.height } });

    test('the Emergency SOS button is fully on screen and large enough to tap', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      const fab = page.locator('a.relief-sos-fab');
      await expect(fab).toHaveCount(1);
      await expect(fab).toBeVisible();
      const box = await fab.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(phone.width);
      expect(box.y + box.height).toBeLessThanOrEqual(phone.height);
      expect(box.height).toBeGreaterThanOrEqual(44);
    });

    test('it needs no sign-in or location: it leads to the SOS page', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      await expect(page.locator('a.relief-sos-fab')).toHaveAttribute('href', /ambulances\.html$/);
    });

    test('there is no sideways scrolling on the SOS page', async ({ page }) => {
      await page.goto('/pages/ambulances.html');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });

    test('the back-to-top button never sits on top of the SOS button', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      await page.evaluate(() => window.scrollTo(0, 800));
      const top = page.locator('.back-to-top-btn');
      await expect(top).toHaveClass(/is-visible/);
      const a = await page.locator('a.relief-sos-fab').boundingBox();
      const b = await top.boundingBox();
      expect(overlap(a, b)).toBe(false);
    });

    test('at the bottom of the page the last footer link is not hidden under the SOS button', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const link = page.locator('footer .legal-links a').last();
      await link.scrollIntoViewIfNeeded();
      const l = await link.boundingBox();
      const f = await page.locator('a.relief-sos-fab').boundingBox();
      expect(overlap(l, f)).toBe(false);
    });

    test('keyboard focus is never hidden under the SOS button', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      const fab = await page.locator('a.relief-sos-fab').boundingBox();
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        const box = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el.classList.contains('relief-sos-fab')) return null;
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        });
        if (box && box.width > 0 && box.height > 0) expect(overlap(box, fab)).toBe(false);
      }
    });

    test('the offline notice sits above the page and does not cover the menu button', async ({ page, context }) => {
      await page.goto('/pages/hospitals.html');
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      const banner = page.locator('#relief-offline-banner');
      await expect(banner).toBeVisible();
      await expect(banner).toContainText('call your local emergency number');
      expect(await banner.evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
      const bannerBox = await banner.boundingBox();
      const burger = await page.getByRole('button', { name: 'Mobile menu' }).boundingBox();
      expect(overlap(bannerBox, burger)).toBe(false);
      await context.setOffline(false);
    });
  });
}

test.describe('SOS activation is single and deliberate (phone)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('one tap opens the dialog once, focus starts on Cancel, and nothing is sent', async ({ page }) => {
    await page.goto('/pages/ambulances.html');
    await page.locator('#relief-emergency-sos-trigger').tap();
    const dialog = page.getByRole('dialog', { name: 'Emergency SOS' });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Cancel Emergency SOS' })).toBeFocused();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  });

  test('a quick second tap in the same place does not confirm the SOS', async ({ page }) => {
    await page.goto('/pages/ambulances.html');
    const trigger = page.locator('#relief-emergency-sos-trigger');
    const box = await trigger.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const confirm = page.getByRole('button', { name: 'Confirm Emergency SOS Request' });
    await expect(confirm).toBeVisible();
    // Press Confirm straight away, as a double tap would.
    await confirm.dispatchEvent('click');
    await expect(page.getByText('Processing Emergency SOS...')).toHaveCount(0);
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  });

  test('Confirm and Cancel stay reachable on a short screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await page.goto('/pages/ambulances.html');
    await page.locator('#relief-emergency-sos-trigger').tap();
    for (const name of ['Confirm Emergency SOS Request', 'Cancel Emergency SOS']) {
      const button = page.getByRole('button', { name });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(480);
    }
  });

  test('Escape closes the dialog and focus returns to the SOS button', async ({ page }) => {
    await page.goto('/pages/ambulances.html');
    await page.locator('#relief-emergency-sos-trigger').tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.locator('#relief-emergency-sos-trigger')).toBeFocused();
  });
});

test.describe('home page on a phone', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('the SOS button stays visible and tappable while the menu is open', async ({ page }) => {
    await openHome(page);
    await page.getByRole('button', { name: 'Mobile menu' }).click();
    const fab = page.locator('a.relief-sos-fab');
    await expect(fab).toBeVisible();
    const box = await fab.boundingBox();
    // The topmost element at the centre of the button is the button itself, so nothing covers it.
    const topmost = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return !!(el && el.closest('a.relief-sos-fab'));
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    expect(topmost).toBe(true);
  });
});
