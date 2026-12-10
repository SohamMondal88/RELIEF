# Low-data mode (Issue #50)

A switch for slow connections and old phones. It is in the footer of every page ("Low-data mode: On/Off") and works without signing in.

## What it does

| Turned on | Kept as it is |
| --- | --- |
| Animations, transitions and smooth scrolling off | Emergency SOS button, dialog and the 112 call link |
| Home page splash screen skipped (and the 1.8 MB animated GIF behind it is never requested) | Facility lists, search and filters |
| Decorative pictures hidden: hero photo, partner logos, app mock-ups, team and testimonial photos | Forms, navigation, the header logo, the security badges |
| Map on hospitals, pharmacies and ambulances hidden. A "Show map" button brings it back, and only then does Leaflet measure it and load tiles | Saved facilities and the offline pages |

Everything essential is plain HTML and text, so nothing critical waits for a picture or the map.

## Who decides

1. Your choice (the switch). Stored as `relief_low_bandwidth` = `on` or `off`. Nothing is written until you press the switch.
2. The browser's Save-Data hint (`navigator.connection.saveData`), when there is no choice. Only some browsers send it.
3. Otherwise off.

An explicit "off" beats Save-Data. "Delete my data" on the dashboard removes the key and the page goes back to following the browser. The key is in the privacy inventory and `PRIVACY_AND_DATA.md`.

## How it works

`assets/js/low-bandwidth.js` is loaded in the `<head>`, before the stylesheets, on every page that has the floating SOS button. It adds the `relief-lowdata` class on `<html>` and its own small `<style>` before the body is parsed, so the rules apply before the browser decides what to fetch. All rules sit under `html.relief-lowdata`, so with the mode off nothing changes. `main.js` skips the splash delay when the class is present. Text comes from `lowdata.*` keys in `en.json` and `bn.json`.

Without `:has()` support the map is simply left visible and no map button appears.

## What was measured, and what was not

Run `node scripts/low-bandwidth-report.js` for file sizes per essential page (on disk, not compressed). Nothing was timed on a network and no browser was run.

- Guaranteed saving: on the home page the splash GIF (about 1.8 MB on disk) is never requested, because the hiding rule is in place before the body exists.
- Hidden but not skipped: an `<img>` without `loading="lazy"` is found by the browser's preload scanner before any script runs. Hidden images on the home page (about 750 KB on disk, plus 5 outside photos of unknown size) are still downloaded until they carry `loading="lazy"`. Issue #95 adds that.
- The Leaflet library and tiles on the directory pages: the map box is hidden, so Leaflet measures it as empty and requests no tiles. The library script itself is still loaded. This was reasoned from how Leaflet works and is not confirmed in a browser.

## Tests

`tests/low-bandwidth.test.js`: who decides, saving and removal, blocked storage, the switch and its aria state, the rules never name SOS, calls, lists, search or forms, every page loads the script once in the head, locale keys, cache list, privacy inventory, and the byte report. `e2e/low-bandwidth.spec.js` is written for a real browser and was only syntax-checked here.
