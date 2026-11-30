const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.join(__dirname, '..');

for (const profile of ['ambulance', 'doctor', 'patient', 'pharmacy']) {
  test(profile + ' profile loads its stylesheet and scripts from stable paths', () => {
    const basePath = '/profiles/' + profile + '/' + profile;
    const html = fs.readFileSync(path.join(root, basePath + '.html'), 'utf8');
    for (const reference of [
      '/profiles/shared/styles.css',
      basePath + '.css',
      '/profiles/shared/utilities.js',
      basePath + '.js',
    ]) {
      assert.ok(html.includes('"' + reference + '"'), reference);
      for (const suffix of ['.html', '', '/']) {
        const url = new URL(reference, 'https://example.test' + basePath + suffix);
        assert.equal(url.pathname, reference);
        assert.ok(fs.existsSync(path.join(root, url.pathname)));
      }
    }
  });
}
