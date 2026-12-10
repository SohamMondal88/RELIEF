# Form errors, inline help and focus

Issue #112. Every form shows a problem the same way, with `assets/js/form-errors.js` (`ReliefFormErrors`).
Appointment and reminder forms already used it (#65); contact, sign-in and sign-up now do too, and the
location panel follows the same rules with its own single field.

## What a person gets

| Situation | What happens |
| --- | --- |
| Submit with several mistakes | An error summary (`role="alert"`, `tabindex="-1"`) lists them, each a link to its field. Focus goes to the summary. |
| Submit with one mistake | Focus goes straight to that field. |
| Each wrong field | `aria-invalid="true"`, and `aria-describedby` points at its message (added after any inline help already in the markup). The message is real text under the field and the border gets thicker, so it is not colour alone. |
| Correct a wrong field | As soon as the value is acceptable the message, `aria-invalid`, the `aria-describedby` link and that line of the summary go away. The summary hides when it is empty. Focus does not move. Fields nobody flagged are not checked while typing. |
| Leave a field (contact form) | Only that field is checked and flagged. |
| The submission as a whole fails (wrong password, "Email already in use", the contact message could not be sent) | A box with `role="alert"` explains it and receives focus (login and sign-up focus the field the message is about). What was typed stays. |
| Anything | Nothing a person typed is ever cleared or rewritten by the error code. |

Inline help (a `.form-hint` paragraph) is tied to its field with a static `aria-describedby`. The error id is
appended after it, and removed again without touching the hint.

## API (`ReliefFormErrors`)

- `applyErrors(doc, errors, { fields, order, summaryId, title, focus })`: the whole form, including summary and focus.
- `showFieldError(doc, key, message, options)` / `clearFieldError(doc, key, options)`: one field (blur, correction).
- `bindLiveCorrection(doc, { fields, summaryId, validate })`: re-checks a flagged field on `input`/`change`.
  `validate()` returns `{ key: message }` for the current values. A radio group listens on `groupId`. Binding twice is harmless.
- `showSubmissionError(doc, { id, message, focus })` / `clearSubmissionError(doc, id)`: form-level problem box.
- `clearErrors`, `bindSummaryLinks`, `buildSummary` as before.

A `fields` entry is `{ focusId, errorId, groupId? }`. Rules live in plain functions that return messages:
`reminders.js` and `appointment-request.js` (existing), `form-validators.js` (login, sign-up) and the
`*Problem` functions in `contact.js`.

## Adding a form

1. Markup: `novalidate` on the form (the script reports errors, not the browser bubble), an empty
   `<span class="error-message" id="x-error" hidden>` after each field, `aria-required="true"` on required
   fields, `autocomplete` where it applies, and a summary `<div class="error-summary" id="form-error-summary" role="alert" tabindex="-1" hidden>`.
2. Load `assets/css/form-errors.css` and `assets/js/form-errors.js` (before your script).
3. In the script: `applyErrors` on submit, `bindSummaryLinks`, `bindLiveCorrection`.
4. For a failure of the submission itself use `showSubmissionError` (or a `role="alert"` box you focus).

## Tests

- `node --test tests/form-error-flows.test.js` drives the real `contact.js` and the helper against a fake page in the
  order a keyboard user works: invalid submit, summary or field focused, correct, submit again. It also checks
  the page markup (ids, `novalidate`, summaries, `aria-required`, hints) and the sign-in, sign-up, appointment,
  reminder and location wiring.
- `e2e/form-errors.spec.js` (Playwright, **not run in the environment that wrote it**) covers real focus order
  and the accessible names. Run `npx playwright test e2e/form-errors.spec.js`.

Known limits: messages are English only (the old alerts were too); the hospitals "suggest a correction" form
has its own, equivalent error elements and was not changed.
