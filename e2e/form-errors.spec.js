// Journey: invalid, then corrected, submissions with the keyboard on the contact, sign-in, sign-up and location
// forms (Issue #112). See docs/FORM_ERRORS.md.
const { test, expect } = require('./fixtures');

test.describe('contact form', () => {
  test('empty submit: summary gets focus, fields are described by their messages, fixing one clears it', async ({ page }) => {
    await page.goto('/pages/contact.html');
    await page.locator('#name').focus();
    await page.keyboard.press('Tab'); // email
    await page.keyboard.press('Tab'); // subject
    await page.getByRole('button', { name: 'Send Message' }).press('Enter');

    const summary = page.locator('#contact-error-summary');
    await expect(summary).toBeVisible();
    await expect(summary).toBeFocused();
    await expect(summary).toHaveAttribute('role', 'alert');
    await expect(page.locator('#name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#name')).toHaveAttribute('aria-describedby', 'name-error');
    await expect(page.locator('#name-error')).toHaveText('Please enter your name');

    // Enter on a summary link moves focus to that field.
    await summary.getByRole('link', { name: 'Please enter your name' }).press('Enter');
    await expect(page.locator('#name')).toBeFocused();

    await page.keyboard.type('Asha Verma');
    await expect(page.locator('#name')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#name-error')).toBeHidden();
    await expect(page.locator('#name')).toHaveValue('Asha Verma');
    await expect(summary.getByRole('link', { name: 'Please enter your name' })).toHaveCount(0);
  });

  test('one mistake: focus goes straight to the field and the other typed values stay', async ({ page }) => {
    await page.goto('/pages/contact.html');
    await page.locator('#name').fill('Asha Verma');
    await page.locator('#email').fill('asha@example.com');
    await page.locator('#message').fill('I would like to help as a volunteer.');
    await page.getByRole('button', { name: 'Send Message' }).click();
    await expect(page.locator('#consent')).toBeFocused();
    await expect(page.locator('#consent-error')).toHaveText('You must agree to the privacy policy');
    await expect(page.locator('#name')).toHaveValue('Asha Verma');
    await expect(page.locator('#message')).toHaveValue('I would like to help as a volunteer.');
    await page.keyboard.press('Space');
    await expect(page.locator('#consent-error')).toBeHidden();
  });

  test('inline help is read with the field', async ({ page }) => {
    await page.goto('/pages/contact.html');
    await expect(page.locator('#email')).toHaveAttribute('aria-describedby', /email-hint/);
    await expect(page.locator('#message')).toHaveAttribute('aria-describedby', /message-hint/);
  });
});

test.describe('login', () => {
  test('empty submit lists both fields, a refused password goes to the alert box and keeps the typed email', async ({ page }) => {
    await page.goto('/pages/login.html');
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.locator('#login-error-summary')).toBeFocused();
    await expect(page.locator('#login-email-error')).toHaveText('Enter your email address.');
    await expect(page.locator('#login-password-error')).toHaveText('Enter your password.');

    await page.locator('#login-email').fill('nobody@example.com');
    await expect(page.locator('#login-email-error')).toBeHidden();
    await page.locator('#login-password').fill('wrong-password');
    await expect(page.locator('#login-error-summary')).toBeHidden();
    await page.getByRole('button', { name: 'Login' }).click();
    await expect(page.locator('#form-message')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#login-password')).toBeFocused();
    await expect(page.locator('#login-email')).toHaveValue('nobody@example.com');
  });
});

test.describe('sign-up', () => {
  test('several mistakes go to the summary; fixing them one by one empties it', async ({ page }) => {
    await page.goto('/pages/signup.html');
    await page.locator('#signup-name').fill('Asha Verma');
    await page.locator('#signup-email').fill('asha@example');
    await page.locator('#signup-password').fill('abcdef');
    await page.locator('#signup-confirm-password').fill('abcdeg');
    await page.getByRole('button', { name: 'Sign Up' }).click();
    const summary = page.locator('#signup-error-summary');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveCount(3);

    await page.locator('#signup-email').fill('asha@example.com');
    await page.locator('#signup-confirm-password').fill('abcdef');
    await page.locator('#terms').check();
    await expect(summary).toBeHidden();
    await expect(page.locator('#signup-name')).toHaveValue('Asha Verma');
    await expect(page.locator('#signup-password')).toHaveValue('abcdef');
  });
});

test.describe('location form', () => {
  test('a place that cannot be found marks the field, is announced, and typing clears it', async ({ page }) => {
    await page.goto('/pages/hospitals.html');
    const input = page.locator('#location-input');
    await input.fill('zzzz not a place zzzz');
    await input.press('Enter');
    const error = page.locator('#location-error');
    await expect(error).toHaveAttribute('role', 'alert');
    await expect(error).not.toBeEmpty({ timeout: 10000 });
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toBeFocused();
    await page.keyboard.type('x');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(error).toBeEmpty();
  });
});
