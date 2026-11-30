const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { validateLocales } = require('../scripts/validate-locales');

test('the supported locale files pass validation', () => {
  assert.deepEqual(validateLocales(), []);
});

test('validation reports malformed JSON, missing and extra keys, and invalid values', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'relief-locales-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  fs.writeFileSync(path.join(directory, 'en.json'), '{"hello":"Hello","number":"Number","signup.terms.end":""}');
  fs.writeFileSync(path.join(directory, 'bn.json'), 'not JSON');
  assert.match(validateLocales(directory).join('\n'), /bn\.json:/);

  fs.writeFileSync(path.join(directory, 'bn.json'), '{"extra":"Extra","number":8,"signup.terms.end":"  "}');
  assert.deepEqual(validateLocales(directory), [
    'bn.json: number must be a string',
    'bn.json: signup.terms.end is empty',
    'bn.json: missing key hello',
    'bn.json: extra key extra',
  ]);
});
