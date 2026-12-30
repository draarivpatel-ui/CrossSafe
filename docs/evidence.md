# Evidence

This file records the evidence base behind CrossSafe: what the committed data shows, who was consulted, and where every number comes from. It is written to be checked, not trusted.

## What I saw

CrossSafe is built from a committed OpenStreetMap snapshot of the streets around Franklin High School in Portland, Oregon (`data/osm-franklin.json`, osm_base 2026-12-28T20:36:08Z, 3573 ways, 1501 nodes). The snapshot was queried from the Overpass API (`scripts/q1.overpassql`) and slimmed by `scripts/slim.js`. Every finding the app reports is recomputed from this file by the test suite; no figure is typed in by hand.

What the data shows on the six saved walk and bike routes:

- 1140 crossing nodes are scored across the snapshot. On the saved routes, 60 crossings are inspected and the map does not tag the crossing type for most of them.
- Sidewalk coverage is incomplete in the map data. Where OpenStreetMap has no `sidewalk=*` tag on a street, CrossSafe reports "sidewalk not mapped (unknown)" rather than claiming no sidewalk exists on the ground. This distinction (unmapped vs. absent) is enforced in `js/score.js` and tested in `tests/score.test.js`.
- Driveway and service-road entrances (`highway=service`) are counted separately as `entrances`, never as street crossings (`js/route.js`, marked `[DESIGN]`).

What the data does not show: crash history and traffic counts are not in this repo. Every crossing uses T = 1.3 ("traffic count unknown") and every piece uses M = 1. This is stated in the README, in the app's own status line, and in `data/sources.json` (`raw["crash-data"].status` = "not_included").

## Who I talked to (with permission)

No person was interviewed for this project. No human subject data of any kind is collected, stored, or shipped. The app makes no network calls at runtime; every asset is same-origin and committed. The school location is the public NCES EDGE point for Franklin High School (NCESSCH 410555001234), a public federal dataset. The demo routes start at named public intersections, not at any home address. The 30 reference-route start points are road centrelines drawn with a fixed seed from OSM residential street midpoints, regenerable by anyone (`scripts/ref-points.js`).

The engineering models are from published public standards, not from private communication:

- AASHTO Green Book stopping sight distance formula (`js/aashto.js`), with the design friction factors from the AASHTO table.
- MUTCD pedestrian clearance interval practice for walking speed and crossing width.
- FHWA Crash Modification Factors (CMF) clearinghouse planning values for the five countermeasure presets (LPI, curb extensions, raised crosswalk, refuge island, RRFB), combined multiplicatively.
- Tefft (2013) pedestrian fatality risk vs. impact speed curves for the severity planning view.

Every one of these is a planning model, not a claim about a specific intersection. The app says so in the workbench intro and in the README.

## Data

Every committed file under `data/` has a provenance entry in `data/sources.json` with its source URL, fetch timestamp, and licence. `python3 scripts/check-data.py` enforces this (rules DS1-DS6, C, O35, O36, N8, CNT) and runs in CI.

| File | Source | Licence |
|---|---|---|
| `data/osm-franklin.json` | Overpass API query of OpenStreetMap | ODbL 1.0 |
| `data/raw/schools.json` | NCES EDGE (U.S. Dept. of Education, IES) | Public domain |
| `data/raw/languages.json` | U.S. Census Bureau ACS via Census Reporter, table C16001 (collapsed B16001), Multnomah County | Public |
| `data/derived-portland.json` | Authored in this repo as an illustrative planning sample; zero crash rows | LicenseRef-CrossSafe-derived |
| `data/routes/` | OSRM on the FOSSGIS demo servers, over OpenStreetMap data | ODbL 1.0 |
| `data/ref/` | Same OSRM servers; 30 seeded start points from OSM residential midpoints | ODbL 1.0 |

The language counts file (`data/raw/languages.json`) records the ACS language-spoken-at-home estimates for Multnomah County. It motivated the Spanish label drafts in `i18n/es.json`. It is not read by the app at runtime; it is committed as context for why Spanish labels exist.

All scores, risk densities, and benchmark figures in the README and in the app are deterministic and recomputed from the committed files by `npm test` (548 tests across 28 files) and by the in-page self-test runner (38 checks). The Monte Carlo weight sensitivity check (`scripts/sensitivity.js`, 1000 draws, seed 20261016) is published in the README with its pass/fail per weight family.
