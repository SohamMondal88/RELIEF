const fs = require('node:fs');
const path = require('node:path');
const { SUPPORTED } = require('../assets/js/i18n');

const localesDirectory = path.join(__dirname, '..', 'assets', 'locales');
// In English the sentence ends after the link. Bengali needs a suffix after it.
const intentionalEmpty = new Set(['en:signup.terms.end']);

function validateLocales(directory = localesDirectory) {
  const diagnostics = [];
  const dictionaries = new Map();

  for (const locale of SUPPORTED) {
    const filename = locale + '.json';
    let dictionary;
    try {
      dictionary = JSON.parse(fs.readFileSync(path.join(directory, filename), 'utf8'));
    } catch (error) {
      diagnostics.push(filename + ': ' + error.message);
      continue;
    }
    if (!dictionary || Array.isArray(dictionary) || typeof dictionary !== 'object') {
      diagnostics.push(filename + ': expected a flat object of translation strings');
      continue;
    }
    dictionaries.set(locale, dictionary);

    for (const [key, value] of Object.entries(dictionary)) {
      if (typeof value !== 'string') {
        diagnostics.push(filename + ': ' + key + ' must be a string');
      } else if (!value.trim() && !(value === '' && intentionalEmpty.has(locale + ':' + key))) {
        diagnostics.push(filename + ': ' + key + ' is empty');
      }
    }
  }

  const english = dictionaries.get('en');
  if (!english) return diagnostics;
  for (const [locale, dictionary] of dictionaries) {
    if (locale === 'en') continue;
    for (const key of Object.keys(english)) {
      if (!Object.hasOwn(dictionary, key)) diagnostics.push(locale + '.json: missing key ' + key);
    }
    for (const key of Object.keys(dictionary)) {
      if (!Object.hasOwn(english, key)) diagnostics.push(locale + '.json: extra key ' + key);
    }
  }
  return diagnostics;
}

if (require.main === module) {
  const diagnostics = validateLocales();
  if (diagnostics.length) {
    console.error(diagnostics.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Locale keys and values passed validation.');
  }
}

module.exports = { validateLocales };
