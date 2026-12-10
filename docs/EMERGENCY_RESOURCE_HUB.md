# Disaster-ready emergency resource hub

Issue #46. Page: `pages/emergency-hub.html`. Code: `assets/js/emergency-hub.js` (uses `emergency-directory.js` and
`emergency-contacts.js`). Data: `assets/data/emergency-resources.json` (links) and `assets/data/emergency-contacts.json` (numbers).
Rules for the numbers are in `docs/EMERGENCY_CONTACTS.md`.

## What the hub does

1. **Route to local emergency services** comes first. It shows the sourced numbers for the chosen region as ordinary `tel:` links.
   RELIEF does not dispatch help, place calls, track calls or contact anyone. The page says so in plain words.
2. **Resources** are link records, split into "Emergency guidance", "General health and planning (not for emergencies)" and
   "Not categorised" (records that do not say which). Inside each part they are grouped by emergency type or by audience (a switch on the page).
   A record with several types or audiences appears in each group.
3. **Flags**: every record shows source, region and a review label in words:
   *Reviewed* (real date inside the review window), *Review overdue* (older than the window), *Not reviewed* (no date, or a date that is
   malformed or in the future). A banner counts how many need attention and a checkbox shows only those.
4. It works without sign-in and without location, on a phone-width layout with 44px controls, and keeps a plain `tel:112` link and a
   no-JavaScript message in the page itself.

## Record fields (resources)

`id`, `title`, `summary`, `origin` (`official` or `relief`), `region` (code or `ALL`), `url`, `source {name,url}`, `lastChecked`
(`YYYY-MM-DD` or `null`), `checkNote`, `keywords`, `emergencyTypes` (`any`, `medical`, `disaster`), `audience`
(`everyone`, `travellers`, `caregivers`, `health-workers`) and `category` (`emergency` or `general`).
Unknown type, audience or category values make the record invalid (it is dropped and the rest still loads). To add a new
type or audience, add it to `EMERGENCY_TYPES` / `AUDIENCES` in `assets/js/emergency-directory.js` and add a test.

## Ownership and review cadence

| Item | Owner | Cadence |
| --- | --- | --- |
| Phone numbers (`emergency-contacts.json`) | RELIEF maintainers, nominated content owner for the emergency section | every 180 days, and immediately after any report of a wrong number |
| Official link resources (`origin: official`) | same owner | every 180 days (`reviewIntervalDays`) |
| RELIEF's own pages listed in the hub | the maintainer responsible for that page (first aid guides: see `docs/FIRST_AID_REVIEW_CHECKLIST.md`) | when the page changes, and every 180 days |
| This hub's code and taxonomy | any contributor, reviewed by a maintainer | on change |

Each review: open the source, confirm it is still the right page and says what the summary says, then set `lastChecked` to that
day and describe what you checked in `checkNote`. If you could not open it, leave the old date (it will turn "Review overdue") or use
`null`, and say why. Never copy a date from another record. Anyone can report a wrong or stale entry by opening a GitHub issue; the
owner should answer within one review cycle.

"Content owner" is a role, not a named person: the repository has no CODEOWNERS file, so the maintainers need to nominate someone and
record the name in the repository (for example in CODEOWNERS) when they do. Until then the cadence above is a policy, not a
scheduled job, and nothing in the site enforces it except the on-page flags.

## What is deliberately not here

* No disaster-specific alerts, maps or live data. The hub links to official portals only.
* No flood, earthquake or heatwave guidance written by RELIEF: none has been reviewed by a qualified source.
* Only India's NDMA home page was opened for disaster content. No other country's disaster agency is listed.
