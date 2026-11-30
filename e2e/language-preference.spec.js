const { test, expect } = require('./fixtures');

test('language selection persists across navigation, reload and other tabs', async ({ page }) => {
  await page.goto('/');
  const select = page.locator('#relief-lang');
  await select.selectOption('bn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');

  await page.goto('/pages/hospitals.html');
  await expect(select).toHaveValue('bn');
  await page.reload();
  await expect(select).toHaveValue('bn');

  const second = await page.context().newPage();
  try {
    await second.goto('/pages/about.html');
    await expect(second.locator('#relief-lang')).toHaveValue('bn');
    await select.selectOption('en');
    await expect(second.locator('#relief-lang')).toHaveValue('en');
  } finally {
    await second.close();
  }
});

test('a blocked storage write leaves the current language switch usable', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'relief_lang') throw new DOMException('Blocked', 'SecurityError');
      return setItem.call(this, key, value);
    };
  });
  await page.goto('/');
  await page.locator('#relief-lang').selectOption('bn');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
});
