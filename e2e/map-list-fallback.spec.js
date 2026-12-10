// Journey: use the directories without the map. The e2e fixtures block the map library and its tiles,
// so these pages run exactly as they do when the map cannot load. Every result must still be usable
// from a semantic list with a keyboard (Issue #80).
const { test, expect } = require('./fixtures');

const PAGES = [
  { path: '/pages/hospitals.html', list: '.hospitals-list', item: '.hospital-card' },
  { path: '/pages/pharmacies.html', list: '.pharmacies-list', item: '.pharmacy-card' },
  { path: '/pages/ambulances.html', list: '.ambulance-list', item: '.ambulance-item' }
];

for (const p of PAGES) {
  test.describe(p.path, () => {
    test('the results are a labelled list and a note explains the missing map', async ({ page }) => {
      await page.goto(p.path);
      const list = page.locator(p.list + ' ul.results-list');
      await expect(list).toHaveAttribute('aria-label', /.+/);
      expect(await page.locator(p.list + ' li' + p.item).count()).toBeGreaterThan(0);
      await expect(page.locator('.map-unavailable')).toContainText('map could not be loaded');
    });

    test('a result can be reached and used with the keyboard', async ({ page }) => {
      await page.goto(p.path);
      const first = page.locator(p.list + ' li' + p.item).first();
      const call = first.locator('a.btn-call').first();
      await call.focus();
      await expect(call).toBeFocused();
      await expect(call).toHaveAttribute('aria-label', /^Call .+/);
      await expect(call).toHaveAttribute('href', /^tel:/);
    });
  });
}
