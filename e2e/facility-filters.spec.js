// Journey: narrow the facility list with filters, see which are active, remove them (Issue #48).
// The facility file has no opening hours or accessibility data yet, so those two filters must stay hidden.
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./fixtures');

const FACILITIES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'data', 'facilities.json'), 'utf8')).facilities;
const cards = (page) => page.locator('.hospital-card');

test.beforeEach(async ({ page }) => {
  await page.goto('/pages/hospitals.html');
  await expect(cards(page)).toHaveCount(FACILITIES.length);
});

test('filters without data behind them are not offered', async ({ page }) => {
  if (!FACILITIES.some((f) => f.hours)) await expect(page.locator('#hours-group')).toBeHidden();
  if (!FACILITIES.some((f) => f.accessibility && f.accessibility.length)) await expect(page.locator('#accessibility-group')).toBeHidden();
});

test('an active filter is shown, can be removed alone, and Reset all filters clears the rest', async ({ page }) => {
  const district = FACILITIES[0].district;
  await page.locator('#location').selectOption(district);
  await expect(page.locator('#active-filters')).toContainText('Area: ' + district);
  await page.getByLabel('Search by name, area or service').fill('zzzz-not-a-hospital');
  await expect(page.locator('.no-results')).toContainText('Try removing a filter');
  await page.getByRole('button', { name: 'Remove filter: Search: zzzz-not-a-hospital' }).click();
  await expect(cards(page).first()).toBeVisible();
  await page.getByRole('button', { name: 'Reset all filters' }).click();
  await expect(cards(page)).toHaveCount(FACILITIES.length);
  await expect(page.locator('#active-filters')).toBeHidden();
});

test('on a small screen the filters fold and the controls stay reachable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.reload();
  await expect(cards(page)).toHaveCount(FACILITIES.length);
  await expect(page.locator('#filters-panel')).not.toHaveAttribute('open', '');
  await page.locator('#filters-panel summary').click();
  await expect(page.locator('#location')).toBeVisible();
});
