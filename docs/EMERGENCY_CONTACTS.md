# Emergency contact directory

Issue #49. Data: `assets/data/emergency-contacts.json`. Code: `assets/js/emergency-contacts.js`.
It is shown on `pages/ambulances.html` (section "Emergency numbers by region").

## What a record holds

| Field | Rule |
| --- | --- |
| `id` | unique, e.g. `in-112` |
| `region` | a code listed in `regions` (`IN`, `EU`, `UK`, `US`) |
| `scope` | `national`, `regional` or `local`. The page prints "National number", "State or regional contact" or "Local contact" so people can tell them apart |
| `service` | what the number is for, in plain words |
| `number` | digits only, optional leading `+`, 3 to 15 digits. Spaces and hyphens are removed. Anything else is rejected so a typo can not become a different dialer instruction |
| `source` | `{ "name", "url" }`. The URL must be `https`. A record without a source is not published |
| `verified` | `YYYY-MM-DD` of the day someone opened the source and checked the number, or `null` |
| `verificationNote` | what was actually checked, or why it was not |

## Verification rules

* Never write a `verified` date you did not earn. `null` is the honest value and the page then says "Not verified".
* A missing, malformed or future date is treated as not verified. It is never assumed to be verified.
* A real date older than `reviewIntervalDays` (180 days in the file) shows "Needs review (verification is old)".
* If the official page cannot be opened, keep `verified: null` and say so in `verificationNote`.
  The 2026-12-10 review could not open `nhm.gov.in` (timeout) or `www.911.gov` (HTTP 403 to an automated request),
  so `in-108`, `in-102` and `us-911` are unverified.
* `in-112` points at the ERSS portal (`112.gov.in`). That page is a JavaScript app, so only its identity was machine-checked.
  Re-check the number by eye on the next review.
* Only national numbers are in the file. No local (city or hospital) contacts are listed because none has been sourced yet.
  To add one, set `scope: "local"`, give the region, and cite the official page that lists it.

## How to review

1. Open each `source.url` in a browser.
2. Confirm the number and service still match.
3. Set `verified` to today's date and write what you checked in `verificationNote`. If you could not check, set `verified` to `null`.
4. Run `node --test tests/emergency-contacts.test.js`.

## Behaviour that must stay true

* Works without sign-in and without location. India is shown first and the person picks another region by hand.
* Unknown region or data that fails to load shows a manual fallback (no number is invented) and the page keeps a plain `tel:112` link for India.
* Tap-to-call is an ordinary link to `tel:<number>`. Nothing dials, clicks or navigates by itself, and RELIEF does not place or relay calls.
* `emergency-sos.js` still holds its own small regional table for the SOS dialog. Moving it onto this file is a follow-up.

## Quick directory (Issue #105)

`pages/emergency-directory.html` searches the phone numbers above plus the pages listed in
`assets/data/emergency-resources.json` (code: `assets/js/emergency-directory.js`).

* `origin: "official"` resources need an `https` URL and an `https` source URL. `lastChecked` is a date only if a person opened that page that day.
* `origin: "relief"` resources are RELIEF's own pages (relative link, no external source). They stay "Not checked" until a real review date exists.
* Search needs every word to match (title or number first, then summary, source, region and keywords). No sign-in, no location.
* Empty search, nothing loaded and one-file-missing each have their own message, and none of them invents a number.
* Mental health or other helplines are not listed yet because no official source for them has been opened and checked. Add them as `contacts` with a source.
