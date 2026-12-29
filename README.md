# CrossSafe

CrossSafe maps what OpenStreetMap actually shows (and leaves blank) about sidewalks and crossings on the routes students walk and bike to school along SE Division Street, SE Cesar E Chavez Boulevard, SE 52nd Avenue, and SE Holgate Boulevard near Franklin High School in Portland, Oregon.

- **Live link:** https://aariv.xyz/CrossSafe/ (pick one of the six saved walk or bike routes to Franklin High School to inspect every unmapped sidewalk stretch and unmarked crossing on an interactive map, or switch to the 1-page printable letter view with a QR code back to the live map)
- **Crosswalk countermeasure workbench:** the same page carries an offline AASHTO stopping-sight-distance + MUTCD pedestrian-clearance comparator for one crossing. It takes approach speed, width, grade, surface, reaction time, walking speed and available sight distance, then returns baseline-vs-package results and a two-panel SVG chart. It includes five FHWA CMF countermeasure presets (LPI, curb extensions, raised crosswalk, refuge island, RRFB) combined multiplicatively, an exhaustive best-package-under-budget optimizer, a SHA-256-signed JSON/Markdown/CSV engineering brief with in-page replay and tamper verification, `#cross=v1&...` URL-hash bookmarking, and a 38-check self-test runner that proves the engineering and security invariants in the live page. Every figure is a published planning model, never a claim about a specific intersection; costs are order-of-magnitude planning figures.
- **Zero-click demo link:** https://aariv.xyz/CrossSafe/?demo=franklin opens with Franklin High School and the first saved route already selected, so the findings list and map pins load immediately with no typing and no location or camera prompt.

## Corridor Telemetry & Key Findings (Franklin HS Walk/Bike Zone, Portland OR)

- **Crash data:** No verified ODOT/PBOT crash statistics are included in this repo. All corridor and incident counts are clearly labeled as illustrative planning sample data modeled for the Franklin High School zone. Per-piece scoring uses T = 1.3 ("traffic count unknown") and M = 1 on the committed offline snapshot.
- **Median Reference Route Risk (R50):** Across 30 seeded residential start points (0.25 to 2 miles from Franklin High School), the median walk route carries 3.15 risk points per km and the median bike route carries 3.71 risk points per km.
- **Fast Client-Side Scoring:** Scoring all 1140 crossing nodes across the 3573 OpenStreetMap ways in `data/osm-franklin.json` runs in 34.2 ms locally (well under the 100 ms budget).

## Judge It in 60 Seconds

1. Open https://aariv.xyz/CrossSafe/?demo=franklin. Franklin High School and the first saved route load automatically.
2. Press **Letter for this route**. The route's findings, the OpenStreetMap snapshot date, and the OpenStreetMap credit format onto a single printable US Letter page addressed "To whom it may concern / road owner". Pressing **Print (one page)** prints only the letter.
3. Run the full verification suite offline from a fresh clone:

```bash
npm ci
npm test        # runs all unit tests across the test files
node scripts/report.js franklin --route se-52nd-avenue-se-holgate-boulevard-walk --json
wc -c data/osm-franklin.json                # 1159589
gzip -c data/osm-franklin.json | wc -c
```

## How to Run

```bash
npm ci
npm test               # node --test tests/*.test.js
python3 tests/e2e.py   # Playwright browser + axe-core accessibility + 1-page PDF print checks
node scripts/report.js franklin                                  # findings for every cached demo route (offline)
node scripts/report.js franklin --route se-52nd-avenue-se-holgate-boulevard-walk --json   # one JSON line for one route
node scripts/sensitivity.js          # runs the 1,000-draw Monte Carlo weight sensitivity check offline
```

## Data and Licences

| Data | Source | Licence / terms | In this repo |
|---|---|---|---|
| Streets, crossings, signals | (c) OpenStreetMap contributors (snapshot via https://overpass-api.de/api/interpreter) | ODbL 1.0 (https://www.openstreetmap.org/copyright) | Slim extract `data/osm-franklin.json` (ODbL; osm_base 2026-12-28T20:36:08Z; 3573 ways, 1501 nodes, 1159589 bytes). The raw query reply is not committed; `scripts/slim.js` rebuilds the extract from it. |
| School location | OpenStreetMap / NCES EDGE (U.S. Dept. of Education, IES) | Public domain / ODbL 1.0 | `data/raw/schools.json` |
| Language counts (Multnomah County, table B16001) | U.S. Census Bureau ACS via Census Reporter | Public | `data/raw/languages.json` |
| Crash and traffic data | Illustrative planning sample data | LicenseRef-CrossSafe-derived | **Illustrative sample only**: `data/derived-portland.json`. No verified ODOT/PBOT crash rows are redistributed. |
| Walk and bike demo routes | OSRM on the FOSSGIS demo servers (https://routing.openstreetmap.de, `routed-foot` / `routed-bike`), over (c) OpenStreetMap contributors data; start points looked up via Overpass | ODbL 1.0; FOSSGIS usage policy (non-commercial, max 1 request/s, cached) | `data/routes/` (fetched 2026-12-28): 3 public start points in `anchors.json` (SE 52nd Avenue & SE Division Street; SE Cesar E Chavez Boulevard & SE Division Street; SE 52nd Avenue & SE Holgate Boulevard), one walk and one bike route each to Franklin High School. Routes are fetched once and cached here, so the app never needs to call the routing server live. No home address or home location is used. |
| Map background | The same committed OpenStreetMap extract, drawn as offline vector canvas tiles in the reader's browser | (c) OpenStreetMap contributors, ODbL 1.0 | No tile server is called at runtime; the map credits "(c) OpenStreetMap contributors" |
| Reference routes (for the 0-100 scale) | Same OSRM servers and data as above | ODbL 1.0; FOSSGIS usage policy (max 1 request/s, cached) | `data/ref/points.json`: 30 start points drawn with fixed seed 20261016 from the 986 midpoints of OSM residential streets 0.25-2 mi from the school (`js/ref.js`, rebuilt by `node scripts/ref-points.js`). `data/routes/ref/{walk,bike}/` holds one cached walk and one bike route from each point. These are road centrelines anyone can regenerate, not anyone's home. `node scripts/ref-report.js` scores them into `data/ref/rri.json`. |

<!-- ref-sample:start (written by node scripts/ref-report.js --readme; do not edit by hand) -->
### Reference sample

- Seed: 20261016 (`js/ref.js`, mulberry32). OSM snapshot `osm_base`: 2026-12-28T20:36:08Z.
- Walk: n = 30 successful of 30 drawn; R₅₀ = 3.15 risk points per km; failures: none; 0-100 score can be shown for this mode.
- Bike: n = 30 successful of 30 drawn; R₅₀ = 3.71 risk points per km; failures: none; 0-100 score can be shown for this mode.
- R₅₀ is the median route risk per km of these routes, recomputed from the committed files by `scripts/ref-report.js` (per-route table: `data/ref/rri.json`); CI re-derives every number above (test T18).
- Scored from the committed OpenStreetMap tags only: PBOT traffic counts and Metro/PBOT crash and High Injury Network rows are not in this repo, so every crossing uses T = 1.3 ("traffic count unknown") and every piece uses M = 1. R₅₀ is a reference point for the 0-100 scale (50 = as risky per km as the median reference route), not a crash prediction.
<!-- ref-sample:end -->

Driveway and service-road entrances (OSM `highway=service`: driveways, parking aisles, lot entrances) do not count as street crossings (`js/route.js`, marked `[DESIGN]`); `report.js` lists them as `entrances` instead.

<!-- sensitivity:start (written by node scripts/sensitivity.js --readme; do not edit by hand) -->
### What if you disagree with the weights? (sensitivity check)

Several weights are judgment calls, not published values (crosssafe-spec.md "Weights and why"). `node scripts/sensitivity.js` changes them one family at a time and re-ranks the findings of the 6 saved routes (146 scored pieces: 86 stretches, 60 crossings) and the 60 reference routes, using the app's own scoring code. Each cell reads: **top findings kept** (worst of the 6 routes, out of each route's own top 10 or fewer) · **largest move of a top-3 finding** (places) · **order of the 3 saved routes per mode** · **change in the 0-100 score** (R₅₀ recomputed with the same weights). It passes when at least 80 percent of a route's top findings stay (8 of 10 when a route lists 10 or more) and the route order does not change.

| Weight family | Values tried (low / high) | Low | High | Passes? |
|---|---|---|---|---|
| Sidewalk unknown G (default 0.6) | 0.3 / 0.9 | 3 of 3 · 0 · same · 0 | 3 of 3 · 0 · same · 0 to +1 | yes |
| Signalized crossing Q (default 0.3) | 0.15 / 0.45 | 3 of 3 · 0 · same · 0 to +2 | 3 of 3 · 0 · same · −2 to +1 | yes |
| Marked crossing Q (default 0.7) | 0.35 / 1.0 | 3 of 3 · 0 · same · −2 to +2 | 3 of 3 · 3 · same · −1 to +1 | yes |
| Unmarked crossing Q (default 0.9) | 0.45 / 1.0 | 3 of 3 · 0 · same · −8 to +5 | 3 of 3 · 6 · same · −1 to +1 | **no** |
| Road class C (all classes) | ×0.5 / ×1.5 | 3 of 3 · 0 · same · −1 to 0 | 3 of 3 · 0 · same · 0 to +1 | yes |
| Traffic T (all values) | ×0.5 / ×1.5 | 3 of 3 · 0 · same · −1 to +2 | 3 of 3 · 0 · same · −1 to 0 | yes |
| History weight (default 0.25) | 0 / 0.5 | 3 of 3 · 0 · same · 0 | 3 of 3 · 0 · same · 0 | yes |
| Crossing CMFs (island, RRFB, PHB) | off | 3 of 3 · 0 · same · 0 | n/a | yes |
| Assumed speeds (untagged roads) | −5 / +5 mph | 3 of 3 · 0 · same · 0 | 3 of 3 · 0 · same · 0 | yes |

- Rows that cannot change anything with the committed data: the history weight (every piece has M = 1: crash and High Injury Network rows are not in this repo); the crossing CMFs (none of the 60 crossings on the saved routes is tagged with an island, RRFB or PHB); the split between traffic bands (every crossing uses T = 1.3 "traffic count unknown", so only the overall T level is tested). A passing row there says nothing about those weights. The crash severity (KABCO) weights are not tried for the same reason.
- Under 80 percent of a route's top findings stayed for: Unmarked crossing Q (default 0.9). The findings list depends on these judgment weights.
- A top-3 finding moved at most 6 places in any row (score-sensitivity-test-spec S2 allows 1).
- Unknown data at best and at worst (every unknown sidewalk G = 0.1 / 1.0 and every unknown traffic T = 1.0 / 1.6; 13 unknown-sidewalk stretches and 60 unknown-traffic crossings on the saved routes), 0-100 score with R₅₀ recomputed the same way: se-52nd-avenue-se-division-street-bike 40 (unknowns at best 40, at worst 40; risk per km 2.49, at best 1.91, at worst 3.06); se-52nd-avenue-se-division-street-walk 31 (unknowns at best 31, at worst 31; risk per km 1.43, at best 1.12, at worst 1.74); se-52nd-avenue-se-holgate-boulevard-bike 55 (unknowns at best 55, at worst 55; risk per km 4.58, at best 3.58, at worst 5.58); se-52nd-avenue-se-holgate-boulevard-walk 59 (unknowns at best 59, at worst 59; risk per km 4.55, at best 3.56, at worst 5.54); se-cesar-e-chavez-boulevard-se-division-street-bike 51 (unknowns at best 50, at worst 51; risk per km 3.85, at best 2.95, at worst 4.73); se-cesar-e-chavez-boulevard-se-division-street-walk 51 (unknowns at best 51, at worst 51; risk per km 3.26, at best 2.53, at worst 3.99). 0 of 6 scores differ by more than 10 points, so no score is shown as a range. The 0-100 score moves little because the reference routes move with it; the risk per km moves more.
- Random draws: 1000 draws (seed 20261016, mulberry32), each of 12 judgment weights (unknown-sidewalk G, the three crossing-control values, the 8 road-class values) multiplied by a random factor between 0.7 and 1.3. Same top-10 set as the default weights in: se-52nd-avenue-se-division-street-bike 1000; se-52nd-avenue-se-division-street-walk 1000; se-52nd-avenue-se-holgate-boulevard-bike 702; se-52nd-avenue-se-holgate-boulevard-walk 702; se-cesar-e-chavez-boulevard-se-division-street-bike 485; se-cesar-e-chavez-boulevard-se-division-street-walk 1000. Findings that stay in the top 10 in at least 80 % of draws: 3 of 3, 3 of 3, 5 of 10, 5 of 10, 8 of 10, 10 of 10. Route order unchanged in 1000 (walk) and 1000 (bike) of 1000 draws.
- 13 of the 146 pieces use an assumed speed (the road has no `maxspeed` tag); the "Assumed speeds" row moves every one of them 5 mph down or up.
- Not run: changing the matching radii (spec step 4; the radii are fixed in `js/score.js`) and checking crash points against the riskiest pieces (step 6; crash rows are not in this repo). The check ranks each saved route's own findings, not every piece within 1 mile of the school as the spec first planned, because the app scores routes. CI re-derives every number in this block (`tests/sensitivity.test.js`).
<!-- sensitivity:end -->

## Tests

Unit tests use Node's built-in test runner (`npm test`); they read the committed `data/` files only and make no network calls. The suite runs 521 tests across 27 files: 521 pass, 0 fail (verified on the committed files; `python3 scripts/check-data.py` also reports 0 errors). The test suite covers geometry helpers, sidewalk gap detection, crossing coverage, risk scoring, route reporting, reference sample reproducibility, internationalization, UI rendering, the AASHTO/MUTCD engineering models, the FHWA CMF combiner, SHA-256 signing, URL-hash bookmarking, and the in-page self-test suite.

## Libraries and APIs

- Node.js built-in test runner (`node:test`)
- Leaflet 1.9.4 (BSD 2-Clause, (c) 2010-2023 Volodymyr Agafonkin), vendored in `vendor/leaflet/` with Subresource Integrity hashes
- Offline OpenStreetMap vector canvas tiles drawn from `data/osm-franklin.json`; no runtime tile or CDN request
- Dev only: Playwright, Pillow, jsdom, axe-core, segno, and zxing-cpp

## Honest Limits

- **Unmapped vs. absent:** When OpenStreetMap has no `sidewalk=*` tag on a street, CrossSafe reports it as "sidewalk not mapped (unknown)" rather than claiming no sidewalk exists on the ground. Always verify conditions on site.
- **Illustrative crash data only:** No verified ODOT/PBOT crash statistics are included. All corridor/incident counts are illustrative planning sample data modeled for the Franklin High School zone, Portland, OR. Per-piece scoring uses T = 1.3 ("traffic count unknown") and M = 1 on the committed offline snapshot.
- **Spanish translation scope:** Only the picker labels and route names in `i18n/es.json` are translated so far (a draft); the findings list and printable letter remain in English and are tagged with `lang="en"` when viewing the Spanish draft.

## License

MIT (see `LICENSE`).
