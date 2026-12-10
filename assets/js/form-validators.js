/**
 * Relief Healthcare Platform - validation rules for the sign-in and sign-up forms (Issue #112).
 *
 * Pure functions: values in, { fieldKey: message } out. An empty object means the values are acceptable.
 * The page scripts hand the result to ReliefFormErrors (form-errors.js), which shows the messages the same
 * way on every form: inline text tied to the field, aria-invalid, an error summary and focus.
 * Nothing here reads or clears the form, so what a person typed always stays.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else {
    root.ReliefFormValidators = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const LIMITS = { name: 100, email: 254, password: 128 };
  const MIN_PASSWORD = 6;

  function text(value) {
    return typeof value === 'string' ? value : '';
  }

  function emailError(raw) {
    const email = text(raw).trim();
    if (email === '') return 'Enter your email address.';
    if (email.length > LIMITS.email) return 'Email address must be ' + LIMITS.email + ' characters or fewer.';
    if (!EMAIL.test(email)) return 'Enter an email address in the form name@example.com.';
    return '';
  }

  function validateLogin(values) {
    const v = values || {};
    const errors = {};
    const email = emailError(v.email);
    if (email) errors.email = email;
    if (text(v.password) === '') errors.password = 'Enter your password.';
    return errors;
  }

  function validateSignup(values) {
    const v = values || {};
    const errors = {};
    const name = text(v.name).trim();
    if (name === '') errors.name = 'Enter your full name.';
    else if (name.length > LIMITS.name) errors.name = 'Name must be ' + LIMITS.name + ' characters or fewer.';
    const email = emailError(v.email);
    if (email) errors.email = email;
    const password = text(v.password);
    if (password === '') errors.password = 'Create a password.';
    else if (password.length < MIN_PASSWORD) errors.password = 'Password must be at least ' + MIN_PASSWORD + ' characters.';
    else if (password.length > LIMITS.password) errors.password = 'Password must be ' + LIMITS.password + ' characters or fewer.';
    const confirm = text(v.confirm);
    if (confirm === '') errors.confirm = 'Type the password again to confirm it.';
    else if (password !== '' && confirm !== password) errors.confirm = 'Passwords do not match.';
    if (!v.terms) errors.terms = 'Agree to the Terms of Service and Privacy Policy to create an account.';
    return errors;
  }

  return { validateLogin: validateLogin, validateSignup: validateSignup, LIMITS: LIMITS, MIN_PASSWORD: MIN_PASSWORD };
});
