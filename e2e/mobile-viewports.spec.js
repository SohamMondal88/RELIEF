// Journeys at a narrow phone, a larger phone, a tablet and a desktop width (Issue #101):
// emergency access, directory search, the appointment request and the dashboard.
//
// Every test checks the same three things for what it opens:
//   1. no blocking horizontal overflow (the page does not scroll sideways),
//   2. the controls a person needs are visible, enabled, inside the viewport and not tiny,
//   3. the control does what it says (a behaviour, not a pixel position).
// Written to run with `npx playwright test e2e/mobile-viewports.spec.js`, see docs/E2E_TESTING.md.
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./fixtures');

const FACILITIES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'data', 'facilities.json'), 'utf8')).facilities;

const VIEWPORTS = [
  { name: 'phone 320', width: 320, height: 568, compact: true },
  { name: 'phone 390', width: 390, height: 844, compact: true },
  { name: 'tablet 768', width: 768, height: 1024, compact: true },
  { name: 'desktop 1280', width: 1280, height: 800, compact: false }
];

// WCAG 2.2 AA (2.5.8) asks for a target of at least 24 by 24 CSS pixels. Primary buttons are checked at 32 high.
const MIN_TARGET = 24;
const MIN_BUTTON_HEIGHT = 32;

// The language switcher sticks out past the right edge on narrow screens. It is a known problem with its own
// test.fixme in navigation.spec.js, so it is named here instead of failing every test. Anything else fails.
const KNOWN_OVERFLOW = '.relief-lang-switch';

/** Fails when the page can be scrolled sideways, and says which elements stick out. */
async function expectNoHorizontalOverflow(page, where) {
  const report = await page.evaluate((known) => {
    const doc = document.documentElement;
    const overflow = doc.scrollWidth - doc.clientWidth;
    if (overflow <= 1) return { overflow, offenders: [] };
    const offenders = [];
    document.querySelectorAll('body *').forEach((el) => {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' || style.visibility === 'hidden' || style.display === 'none') return;
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.right > doc.clientWidth + 1 && !el.closest(known)) {
        offenders.push((el.id ? '#' + el.id : '') + '.' + String(el.className).split(' ')[0] + ' <' + el.tagName.toLowerCase() + '> right=' + Math.round(box.right));
      }
    });
    return { overflow, offenders: offenders.slice(0, 5) };
  }, KNOWN_OVERFLOW);
  if (report.overflow > 1 && report.offenders.length === 0) {
    test.info().annotations.push({ type: 'known-issue', description: `${where}: only ${KNOWN_OVERFLOW} sticks out (see navigation.spec.js)` });
    return;
  }
  expect(report.offenders, `${where}: page scrolls sideways by ${report.overflow}px`).toEqual([]);
}

/** A control a person can actually use: shown, enabled, inside the viewport's width and big enough to hit. */
async function expectUsable(locator, { minHeight = MIN_TARGET, label } = {}) {
  await expect(locator, label).toBeVisible();
  await expect(locator, label).toBeEnabled();
  const viewport = locator.page().viewportSize();
  const box = await locator.boundingBox();
  expect(box, label).not.toBeNull();
  expect(box.x, `${label}: left edge`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label}: right edge`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.width, `${label}: width`).toBeGreaterThanOrEqual(MIN_TARGET);
  expect(box.height, `${label}: height`).toBeGreaterThanOrEqual(minHeight);
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    // ------------------------------------------------------------------------------------------------ navigation
    test('the menu is a button on narrow screens and plain links on a wide one', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      await expect(page.locator('.main-content')).toBeVisible({ timeout: 8000 });
      const burger = page.getByRole('button', { name: 'Mobile menu' });
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      if (vp.width <= 992) {
        await expectUsable(burger, { label: 'menu button' });
        await burger.click();
        await expect(burger).toHaveAttribute('aria-expanded', 'true');
        await expect(nav.getByRole('link', { name: 'Contact' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(burger).toHaveAttribute('aria-expanded', 'false');
      } else {
        await expect(burger).toBeHidden();
        for (const name of ['Home', 'About Us', 'Contact', 'Login', 'Sign Up']) {
          await expect(nav.getByRole('link', { name })).toBeVisible();
        }
      }
    });

    // ------------------------------------------------------------------------------------------ emergency access
    test('emergency: the SOS page offers the SOS button and a direct call without sign-in or location', async ({ page }) => {
      await page.goto('/pages/ambulances.html');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      const trigger = page.locator('#relief-emergency-sos-trigger');
      await expectUsable(trigger, { minHeight: MIN_BUTTON_HEIGHT, label: 'SOS button' });
      const call = page.getByRole('link', { name: /Direct Call 112/ });
      await expectUsable(call, { minHeight: MIN_BUTTON_HEIGHT, label: 'call 112' });
      await expect(call).toHaveAttribute('href', 'tel:112');
      await expectNoHorizontalOverflow(page, 'ambulances');

      // The floating button is on every page and also needs no account or location.
      await expectUsable(page.locator('a.relief-sos-fab'), { label: 'floating SOS button' });
    });

    test('emergency: the SOS dialog fits the screen, starts on Cancel, and Cancel and Confirm can be reached', async ({ page }) => {
      await page.goto('/pages/ambulances.html');
      await page.locator('#relief-emergency-sos-trigger').click();
      const dialog = page.getByRole('dialog', { name: 'Emergency SOS' });
      await expect(dialog).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cancel Emergency SOS' })).toBeFocused();

      const box = await dialog.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
      expect(box.height).toBeLessThanOrEqual(vp.height + 1);

      for (const name of ['Confirm Emergency SOS Request', 'Cancel Emergency SOS']) {
        const button = page.getByRole('button', { name });
        await button.scrollIntoViewIfNeeded();
        await expectUsable(button, { minHeight: MIN_BUTTON_HEIGHT, label: name });
      }
      // Nothing was sent just by opening it.
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.locator('#relief-emergency-sos-trigger')).toBeFocused();
    });

    test('emergency: every page reaches emergency help from the floating button', async ({ page }) => {
      for (const route of ['/index.html', '/pages/hospitals.html', '/pages/doctors.html', '/pages/appointments.html', '/pages/dashboard.html']) {
        await page.goto(route);
        const fab = page.locator('a.relief-sos-fab');
        await expect(fab, route).toHaveCount(1);
        await expect(fab, route).toHaveAttribute('href', /ambulances\.html$/);
        await expectUsable(fab, { label: route });
      }
    });

    // ------------------------------------------------------------------------------------------ directory search
    test('directory: search, filter and read results without sideways scrolling', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      const cards = page.locator('.hospital-card');
      await expect(cards).toHaveCount(FACILITIES.length);

      const search = page.getByLabel('Search by name, area or service');
      await expectUsable(search, { minHeight: MIN_BUTTON_HEIGHT, label: 'search box' });
      await search.fill('Bankura');
      const expected = FACILITIES.filter((f) => `${f.name} ${f.district} ${(f.services || []).join(' ')}`.toLowerCase().includes('bankura')).length;
      expect(expected).toBeGreaterThan(0);
      await expect(cards).toHaveCount(expected);
      await expect(page.locator('#directory-status')).toContainText(`${expected} `);

      const first = cards.first();
      await first.scrollIntoViewIfNeeded();
      const card = await first.boundingBox();
      expect(card.x + card.width).toBeLessThanOrEqual(vp.width + 1);
      const call = first.locator('a.btn-call');
      if (await call.count()) await expectUsable(call, { label: 'Call button' });
      await expectUsable(first.locator('button.btn-save'), { label: 'Save button' });

      await search.fill('zzzz-not-a-hospital');
      await expect(cards).toHaveCount(0);
      await expect(page.locator('.no-results')).toBeVisible();
      await expectNoHorizontalOverflow(page, 'hospitals (empty state)');
    });

    test('directory: the filters are usable and "Use my location" is optional', async ({ page }) => {
      await page.goto('/pages/hospitals.html');
      await expect(page.locator('.hospital-card').first()).toBeVisible();
      await expectUsable(page.locator('#location'), { minHeight: MIN_BUTTON_HEIGHT, label: 'area filter' });
      await page.locator('#location').selectOption('Kolkata');
      const kolkata = FACILITIES.filter((f) => f.district === 'Kolkata').length;
      await expect(page.locator('.hospital-card')).toHaveCount(kolkata);

      await expectUsable(page.locator('#use-my-location'), { minHeight: MIN_BUTTON_HEIGHT, label: 'use my location' });
      // Location is denied in fixtures.js. The list stays usable and says why.
      await page.locator('#use-my-location').click();
      await expect(page.locator('.hospital-card').first()).toBeVisible();
      await expectNoHorizontalOverflow(page, 'hospitals (filtered)');
    });

    // ----------------------------------------------------------------------------------------- appointment request
    test('appointment: the three steps are usable and a mistake shows a summary inside the screen', async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem('selectedDoctor', JSON.stringify({ id: 1, name: 'Test Doctor', specialty: 'General Physician', location: 'Kolkata' }));
      });
      await page.goto('/pages/appointments.html');
      await expectNoHorizontalOverflow(page, 'appointments step 1');
      await expect(page.locator('.doctor-summary')).toContainText('Test Doctor');
      await expectUsable(page.locator('.form-step.active .btn-next'), { minHeight: MIN_BUTTON_HEIGHT, label: 'Continue (step 1)' });
      await page.locator('.form-step.active .btn-next').click();

      // Step 2: Continue without a date shows a mistake and keeps the person on the step.
      await expectUsable(page.locator('#preferred-date'), { minHeight: MIN_BUTTON_HEIGHT, label: 'date' });
      await page.locator('.form-step.active .btn-next').click();
      const summary = page.locator('#appointment-error-summary');
      await expect(summary).toBeVisible();
      const box = await summary.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
      await expect(page.locator('.booking-steps .step.active')).toHaveAttribute('data-step', '2');

      // Fix it and move on.
      const tomorrow = await page.evaluate(() => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        const pad = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      });
      await page.locator('#preferred-date').fill(tomorrow);
      await page.locator('label[for="window-morning"]').click();
      await expectNoHorizontalOverflow(page, 'appointments step 2');
      await page.locator('.form-step.active .btn-next').click();

      // Step 3: the details form and its Submit button are reachable, and an empty submit explains itself.
      await expect(page.locator('.booking-steps .step.active')).toHaveAttribute('data-step', '3');
      for (const id of ['patient-name', 'patient-email']) {
        await expectUsable(page.locator('#' + id), { minHeight: MIN_BUTTON_HEIGHT, label: id });
      }
      const submit = page.getByRole('button', { name: 'Submit Request' });
      await submit.scrollIntoViewIfNeeded();
      await expectUsable(submit, { minHeight: MIN_BUTTON_HEIGHT, label: 'Submit Request' });
      await submit.click();
      await expect(summary).toBeVisible();
      await expectNoHorizontalOverflow(page, 'appointments step 3');
      // Nothing is sent: the request is only saved on this device once the form is valid.
      await expect(page.locator('#request-status')).not.toContainText('saved');
    });

    // -------------------------------------------------------------------------------------------------- dashboard
    test('dashboard: the summary cards, the reminder form and the assistant fit and work', async ({ page }) => {
      await page.goto('/pages/dashboard.html');
      await expect(page.locator('#reminder-list')).toContainText('No reminders yet.');
      await expectNoHorizontalOverflow(page, 'dashboard');

      for (const id of ['kpi-reminders', 'kpi-appointments', 'kpi-adherence']) {
        const kpi = await page.locator('#' + id).boundingBox();
        expect(kpi.x + kpi.width, id).toBeLessThanOrEqual(vp.width + 1);
      }

      const medicine = page.getByLabel('Medicine or label');
      await medicine.scrollIntoViewIfNeeded();
      await expectUsable(medicine, { minHeight: MIN_BUTTON_HEIGHT, label: 'medicine' });
      await expectUsable(page.getByLabel('Time (every day)'), { minHeight: MIN_BUTTON_HEIGHT, label: 'time' });
      await medicine.fill('Vitamin D');
      await page.getByLabel('Time (every day)').fill('08:00');
      const save = page.getByRole('button', { name: 'Save Reminder' });
      await expectUsable(save, { minHeight: MIN_BUTTON_HEIGHT, label: 'Save Reminder' });
      await save.click();
      await expect(page.locator('.reminder-item', { hasText: 'Vitamin D' })).toBeVisible();
      await expect(page.locator('#kpi-reminders')).toHaveText('1');

      // Reminder row actions stay on screen.
      for (const name of [/edit/i, /pause/i, /done/i]) {
        await expectUsable(page.locator('.reminder-item').getByRole('button', { name }).first(), { label: String(name) });
      }

      const ask = page.getByLabel('Ask Relief Assistant about symptoms, hospitals, medicines');
      await ask.scrollIntoViewIfNeeded();
      await expectUsable(ask, { minHeight: MIN_BUTTON_HEIGHT, label: 'assistant input' });
      await ask.fill('Find nearby hospitals');
      await page.getByRole('button', { name: 'Send' }).click();
      await expect(page.locator('#chatbot-messages')).toContainText('Hospitals page');
      await expectNoHorizontalOverflow(page, 'dashboard (after use)');
    });
  });
}
