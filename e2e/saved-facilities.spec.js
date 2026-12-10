// Journey: save a facility, see that it is kept on this device only, remove it (Issue #54).
const { test, expect } = require('./fixtures');
const { storedJson } = require('./helpers');

const cards = (page) => page.locator('.hospital-card');

test.beforeEach(async ({ page }) => {
  await page.goto('/pages/hospitals.html');
  await expect(cards(page).first()).toBeVisible();
});

test('the page says the saved list stays on this device and is not synced', async ({ page }) => {
  await expect(page.locator('#saved-sync-note')).toContainText('Saved on this device only');
  await expect(page.locator('#saved-sync-note')).toContainText('not synced to an account');
});

test('saving and removing keep the card button, the saved list and the stored data in step', async ({ page }) => {
  const first = cards(page).first();
  const name = (await first.locator('.hospital-name').innerText()).trim();
  const save = first.getByRole('button', { name: `Save ${name} on this device` });
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#saved-status')).toContainText('saved on this device only');
  const saved = await storedJson(page, 'relief_saved_facilities');
  expect(saved).toHaveLength(1);
  expect(Object.keys(saved[0]).sort()).toEqual(['id', 'location', 'name', 'phone', 'savedAt']);

  await page.getByRole('button', { name: `Remove ${name} from saved facilities` }).click();
  await expect(save).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#saved-facilities-list')).toContainText('No saved facilities yet');
});

test('a saved facility that is missing from the directory is flagged and can be removed', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('relief_saved_facilities', JSON.stringify([{ id: 'gone-1', name: 'Closed Clinic', location: 'Old Road', phone: '', savedAt: 1 }])));
  await page.reload();
  await expect(page.locator('#saved-facilities-list')).toContainText('No longer in the directory');
  await page.getByRole('button', { name: 'Remove Closed Clinic from saved facilities' }).click();
  await expect(page.locator('#saved-facilities-list')).toContainText('No saved facilities yet');
});
