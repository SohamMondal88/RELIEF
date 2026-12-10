# Error handling and retries

All failed requests go through `assets/js/request-resilience.js` (`ReliefResilience`).
`api.js` uses it for every RELIEF backend call; `hospitals.js` uses it for the facility list, and the four directories share their states through `directory-states.js` (see below).

## What users see

| Failure | Title | Recovery |
| --- | --- | --- |
| Offline (`navigator.onLine === false`) | You are offline | Try again |
| Timeout (8 s backend, 10 s facility list) | This is taking too long | Try again |
| 401 | Please sign in | Sign in link |
| 403 | Not allowed | Contact support |
| 429 | Too many requests | Wait, then try again |
| Other 4xx | We could not accept that | Fix input (no retry button: it cannot succeed) |
| 5xx / unreachable | Something went wrong on our side | Try again |

Every screen uses the same four states (`renderState`): **loading** (`role=status`), **empty**,
**success** and **error** (`role=alert`). Error text is never taken from the server. Pages that
people may open in a health emergency (facility list) add "If this is an emergency, call your local
emergency number now."

## Retries

* **Reads** (GET): up to 2 retries on timeouts, network errors, 5xx and a `Retry-After` of 5 s or less,
  with exponential backoff and jitter. 4xx (except 408/429) are never retried.
* **Writes** (POST/PUT/PATCH/DELETE): never retried automatically once the request may have reached the
  server. They are retried only if the request never left the browser (offline).
* Every write sends an `Idempotency-Key` header. If the first attempt fails, the error carries
  `error.idempotencyKey`; a user-initiated "Try again" must pass it back
  (`submitFacilityCorrection(data, { idempotencyKey })`). Facility corrections do this per suggestion.
  **Backend requirement:** to make a repeat truly safe, the backend must treat a repeated
  `Idempotency-Key` as the same submission, and its CORS config must allow the header.

## Request IDs

If the backend sends `X-Request-Id` (or `X-Correlation-Id`) the id is attached to the error as
`requestId` and shown to the user as "Reference: ..." so support can find the request. Cross-origin
backends must list the header in `Access-Control-Expose-Headers`. Ids are only kept if they are short and
alphanumeric; anything else (for example a token in a header by mistake) is dropped.

## Logging

`logError` records time, context, kind, HTTP status, attempts, request id and the URL **path**.
It never records request or response bodies, headers, query strings, user input or server error text.
`redact()` additionally strips passwords, tokens, emails, phone numbers and health-related keys from
any extra fields. `ReliefResilience.diagnosticsText()` returns the last 20 entries for pasting to support.

## Non-critical features

`degrade(name, fn, { fallbackValue, onFallback })` keeps the page working when an extra fails. The
hospitals page keeps the list usable if the map library does not load or throws.

## Directory states (hospitals, doctors, pharmacies, ambulances)

`assets/js/directory-states.js` (`DirectoryStates`) gives the four directories one pattern, drawn with
`renderState` and styled by `assets/css/directory-ui.css`:

| State | Meaning | Role | Retry |
| --- | --- | --- | --- |
| loading | the list is being read | `status` | no |
| empty | the source answered and holds no records. It never means "nothing nearby" | `status` | no |
| no-match | there are records but the search or filters leave none. Offers "Clear all filters" when filters are active | `status` | no |
| error | the list could not be loaded or read (offline, timeout, 5xx, unreadable or wrong-shaped data, every record broken) | `alert` | "Try again" when a retry can help |

* Error and empty are never mixed up: an error says "This is a problem loading the list. It does not mean there are no ...", and an empty list says it does not mean there are none nearby.
* The empty, no-match and error states add a `tel:112` link next to the state box. It needs no sign-in and no location. The loading box contains only its message. Each page also keeps its own emergency actions (112 note, SOS, call buttons) outside the list container, so no state replaces them.
* Pages with sample records (doctors, pharmacies, ambulances) say so in a `#demo-note` ("Sample listings for demonstration only..."), their headings end in "(sample listings)", and nothing is called live, verified or available.
* The sample listings sit behind a source function. A real provider integration registers `window.ReliefDirectorySources.doctors` (or `pharmacies`, `ambulances`) returning a list or a promise of one. Until then the pages use their sample list.
* `DirectoryStates.createLoader` runs the life cycle and drops the answer of an older, slower run, so a late response cannot overwrite a newer one.

Tests: `tests/directory-states.test.js` (wording, markup, retry, loader) and `tests/directory-pages.test.js` (each page, each state).

## Tests

`tests/request-resilience.test.js` covers timeout, offline, 4xx, 5xx, 429/Retry-After, duplicate-safe
writes, request ids and log redaction. `e2e/facility-search.spec.js` covers the facility list
(offline, 503 then success, 404).
