// Issue #50: low-data mode in a real browser. Written to run with `npx playwright test e2e/low-bandwidth.spec.js`.
// It was only syntax-checked where it was written; nothing here sends or measures real traffic.
const { test, expect } = require('@playwright/test');

test.describe('low-data mode', () => {
  test('is off by default and the switch turns it on and off', async ({ page }) => {
    await page.goto('/pages/hospitals.html');
    const toggle = page.locator('#relief-lowdata-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveClass(/relief-lowdata/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/relief-lowdata/);
    await page.locator('#relief-lowdata-toggle').click();
    await expect(page.locator('html')).not.toHaveClass(/relief-lowdata/);
  });

  test('keeps emergency access and search, and brings the map back on request', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('relief_low_bandwidth', 'on'));
    await page.goto('/pages/hospitals.html');
    await expect(page.locator('#map')).toBeHidden();
    await expect(page.getByRole('link', { name: /emergency/i }).first()).toBeVisible();
    await expect(page.getByRole('searchbox').or(page.getByRole('textbox').first())).toBeVisible();
    await page.locator('#relief-map-toggle').click();
    await expect(page.locator('#map')).toBeVisible();
  });

  test('home page skips the splash screen', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('relief_low_bandwidth', 'on'));
    await page.goto('/');
    await expect(page.locator('.splash-screen')).toBeHidden();
  });
});
