const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const profiles = path.join(__dirname, '..', 'profiles');
const expectedActions = {
  ambulance: ['Go Offline', 'Mark En Route'],
  doctor: ['Set as Busy', 'Add Availability'],
  patient: ['Emergency', 'New Consultation'],
  pharmacy: ['New Order', 'Refresh Stock'],
};

for (const [profile, labels] of Object.entries(expectedActions)) {
  test(profile + ' profile keeps its action labels without remote scripts', () => {
    const html = fs.readFileSync(path.join(profiles, profile, profile + '.html'), 'utf8');
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc=["'](?:https?:)?\/\//i);
    assert.match(html, /<link\b[^>]*font-awesome[^>]*\bintegrity="sha384-/i);
    const plainButtons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)]
      .map((match) => match[1].replace(/<[^>]+>/g, '').trim());
    for (const label of labels) assert.ok(plainButtons.includes(label), label);
  });
}
