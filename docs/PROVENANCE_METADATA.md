# Provenance and review metadata

Issue #79. Code: `assets/js/provenance.js` (global `ProvenanceMeta`). Used under every first aid guide on `pages/firstaid.html`.
It is written so any other health content (a public health resource, a facility note, a chatbot answer card) can show the same block by
passing it the same kind of record.

## The record

```js
provenance: {
  status: 'source-checked',          // 'not-reviewed' | 'source-checked' | 'clinical-review'
  source: { name: 'Publisher, page title', url: 'https://publisher.example/page' },   // https only
  lastReviewed: '2026-11-20',        // real date, YYYY-MM-DD, not in the future
  nextReview: '2027-05-20',          // optional, after lastReviewed
  reviewer: 'Name, role'             // required for 'clinical-review'
}
```

Put it on a guide in `assets/js/firstaid.js` as a `provenance` property. A guide without one is shown as **Not reviewed**.

The three statuses are the ones in `docs/FIRST_AID_REVIEW_CHECKLIST.md` section 2:
`not-reviewed` = `Not reviewed`, `source-checked` = `Source-checked`, `clinical-review` = `Clinician reviewed`.
(The code key avoids the words "clinician reviewed" because `tests/first-aid-review.test.js` forbids that wording on the site until a real clinician sign-off exists.)

## What is shown

| Situation | What the page says |
|---|---|
| No record, `null`, or not an object | "Not reviewed", "Source: none recorded", "Review date: none recorded" and a plain note. No source or date is invented |
| Status claims a review but the source link, the date or (for clinical-review) the reviewer is missing or malformed | Shown as "Not reviewed". The mistake is listed in `describe(record).problems` for tests and debugging |
| Source name but no usable link | Name as plain text with "(no valid link recorded)" and the status stays "Not reviewed" |
| `source-checked` | "Checked against its source (not a clinical review)", source link, last reviewed date, next review date |
| `clinical-review` | "Clinical review recorded" plus the reviewer as "Name, role" |
| Review older than `nextReview`, or older than about 6 months when no `nextReview` | Extra "Review overdue" flag in words |

Dates are always written like `10 Dec 2026` (not taken from the browser's locale) and also given to assistive technology and scripts in a `<time datetime="YYYY-MM-DD">` element.
Source links must be `https` and open with `rel="noopener noreferrer"`.

## Rules for editors

1. Never add a source or date you did not open and check. Follow the checklist in `docs/FIRST_AID_REVIEW_CHECKLIST.md` and update its register row in the same pull request. `tests/provenance.test.js` fails if the number of guides with a `provenance` record differs from the number of register rows that are not "Not reviewed".
2. Changing the steps or warnings of a guide means removing or downgrading its record until it is checked again.
3. Do not set `clinical-review` unless a licensed clinician read the final text and the register has their name, role and date.

## Offline

`sw.js` saves `provenance.js` with the first aid page (cache version raised to `v7`), so the block also shows offline.
