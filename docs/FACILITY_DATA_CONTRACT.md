# Facility data contract

Every record in `assets/data/facilities.json` must follow this contract. It is checked by
`assets/js/facility-schema.js` when the hospitals page loads, and by
`tests/facility-contract.test.js` in CI (`node --test`).

Current version: **1**

## Fields

| Field | Required | Type | Rules |
| --- | --- | --- | --- |
| `id` | yes | text | Unique across the file, 1 to 64 characters, no `<` or `>` |
| `name` | yes | text | Not empty, up to 200 characters, no `<` or `>` |
| `type` | yes | text | Usually one of `hospital`, `phc`, `clinic`, `pharmacy`, `diagnostic`. Any other value is accepted with a warning |
| `district` | yes | text | Not empty, up to 100 characters |
| `address` | no | text or `null` | Up to 300 characters |
| `phone` | no | text or `null` | 7 to 15 digits; only digits, spaces, `+`, `-`, `(`, `)`, `.` |
| `hours` | no | text or `null` | Up to 200 characters |
| `services` | no | list of text | Up to 40 items, each 1 to 80 characters |
| `accessibility` | no | list of text or `null` | Up to 20 items, each 1 to 80 characters, for example `"Wheelchair accessible entrance"`. Missing or `null` means **unknown**, not "no access features" |
| `lat`, `lng` | no | numbers | Give both or neither. Latitude -90 to 90, longitude -180 to 180. `0,0` is rejected. A point outside West Bengal is accepted with a warning |
| `verified` | no | `true` / `false` | `true` needs `source` and `lastChecked` |
| `source` | no | text or `null` | Where the information came from, up to 300 characters |
| `lastChecked` | no | `YYYY-MM-DD` | A real date, not in the future |

Missing, `null` and absent optional fields are all fine. The directory shows "Not verified",
omits unknown contact details and sorts facilities without coordinates last.

The file itself is either `{ "schemaVersion": 1, "facilities": [ ... ] }` or a bare list.

## How the directory filters use the data

The hospitals page offers a filter only when some record has the data behind it. With the data as it is now (no `hours` and no `accessibility` values) those two filters are not shown at all.

- **Services** and **accessibility**: the choices are the distinct values found in the records. A record with no `accessibility` list is left out only when an accessibility filter is chosen. It is never treated as "accessible" or as "not accessible".
- **Opening hours** has three choices, each shown only when a record can back it up:
  - **Hours listed**: the record has any `hours` text.
  - **Open now** and **Open 24 hours**: the record's `hours` is in a format the page can read **and** the record is currently `verified` (source, verifier and a check date inside the review window, see FACILITY_VERIFICATION_POLICY.md). Readable formats: `Open 24 hours`, `24/7`, and `;`-separated parts like `Mon-Sat 9:00-15:00; Sun closed` or `Daily 08:00-20:00` (24 hour clock, start before end, one range per day). Anything else (am/pm, "9-5", overnight ranges, free text) is not guessed.
  - "Now" is read in **India Standard Time (UTC+5:30, no daylight saving)**, because every record is in West Bengal, whatever time zone the device is set to. The device clock is trusted, so a wrong clock gives a wrong answer. A listing never accounts for public holidays, so "Open now" always says "listed hours".
  - A day that is not in the text is **unknown**, not closed. Write `Sun closed` to say it is closed.
- Records whose hours are unknown (none, unreadable, not verified, day not listed) are neither open nor closed. An "open now" search leaves them out and says how many, and that this does not mean they are closed.

## How the directories sort (Issue #86)

`assets/js/directory-sort.js` is the only sorter. Every sort is a total order: the chosen key, then name (ignoring case), then `id`, then the position in the input, so the same records always give the same list.

| Sort | Uses | Records without it |
| --- | --- | --- |
| Name (A to Z) | `name` | sorted by `id` |
| Distance | a valid `lat` and `lng` on the record **and** a valid saved visitor location | last, A to Z, with no distance shown |
| Opening hours listed first (hospitals) | `hours` has real text. The text is not read, only its presence | after those with hours, A to Z |
| Home delivery listed first (pharmacies) | `services` includes "Home Delivery" | after those that list it, A to Z |

A position is valid when both numbers are finite and in range and the pair is not `0,0`. Text such as "2.5 miles away" in an address is never turned into a distance. If distance is chosen without a saved location, or no record has a valid position, the list is sorted A to Z and the status line says why. A sort choice is only offered when at least one record can be ordered by it. There is no rating, popularity or "available now" sort because the directories carry no such data, and the sample doctor and pharmacy listings no longer show ratings, reviews or availability.

The status line (`role="status"`) reports the count, the filters in use and any sort note, and an empty result lists the filters in use with a "Clear all filters" button.

## What happens to a bad record

On the hospitals page each record is checked before it is used:

- A record that breaks a rule is **quarantined**: it is left out of search results and the browser console lists its id and the reasons. The rest of the directory loads normally.
- A repeated `id` quarantines the later record.
- If the file itself is unusable (not a list, or a newer schema version than the site understands) the page shows its normal "could not be loaded" state with a retry button.
- An unknown `type` is shown, filterable by its own text, and reported as a warning.

In CI the real dataset must have **no** quarantined records.

## Changing the contract

| Change | Version | What to do |
| --- | --- | --- |
| Add an optional field | unchanged | Add it to `OPTIONAL_FIELDS` in `facility-schema.js`, to the table above and to the changelog |
| Allow a new `type` | unchanged | Add it to `KNOWN_TYPES` and to `FACILITY_TYPES` in `facility-utils.js` |
| Make a field required, rename or remove a field, tighten a rule that existing data may break | **bump** | Increase `SCHEMA_VERSION`, update `schemaVersion` in the data file and this page, migrate the data in the same pull request |

A data file with a higher `schemaVersion` than the code is refused, so an older site never reads a
format it does not understand.

## Fixtures

`tests/fixtures/facilities/` holds fictional records (made-up names, `5550` numbers and
`example.org` links). Do not put real people or real private numbers there.

- `valid-realistic.json` has one of every type, a record with only required fields, and an unknown type
- `invalid-records.json` lists broken records with the error each must produce

Shared fake hospital, doctor, pharmacy and ambulance records for other tests live in `tests/fixtures/providers/`, see [PROVIDER_TEST_FIXTURES.md](PROVIDER_TEST_FIXTURES.md).

To cover a new rule, add a case to `invalid-records.json`.

## Changelog

- **1** (optional `accessibility` list added, no version change): first version. Required `id`, `name`, `type`, `district`; optional contact, location and verification fields.
