# LXR Perf Tool

Static Elixir takeoff and landing performance app with optional M&B,
weather cross-checks and a printable kneeboard summary.

Takeoff opens blank. Select a runway or enter one manually, check its condition,
tap **Fetch METAR** or enter the weather, then tap **Calculate**. Landing mirrors the departure inputs until
you select its own preset or manual entry. Calculate each phase separately.
Edits clear affected results. The combined summary and PDF require both phases.
The performance tables use the fixed AFM 630 kg reference. M&B is independent
and excluded from the summary and PDF unless enabled on the M&B tab. No data
is imported from AviBrief.

The tablet layout follows the mobile example on page 5 of APFC Section 2.
The app uses Elixir data and true headings. No Boeing performance data applies.
The smallest applicable OM-C distance margin is shown. Selecting an intersection
uses its declared distances for checks, summary and export. Both numbered
runways show the taxiways listed in `data/runways.json` for either direction.
For the selected direction the position is full TORA minus intersection TORA.
For the reciprocal it is that intersection's TORA. Landing distances start at
the landing threshold. These positions are visual estimates only. Verify
usable exits, restrictions and distances against current airport charts.

Solid lines mark the AFM-based ground run and distance over 50 ft. The triangle
and shaded runway end at the 50 ft distance for the selected condition.
The graphic uses the app's table temperature and OM-C wind. These are estimates,
and can differ from the paper trace with actual OAT and full wind. Dashed lines
show the OM-C requirements, which still govern the margin. The TORR bar shows
the TORA check even though its requirement is derived from AFM TODR.
The landing graphic shows a shared AFM landing distance once when dry and wet
values match. When surface factors differ, the table also shows both AFM
distances and the runway illustrates the selected condition. Taxiways and
vacates sit outside the pavement. Full-height dashed OM-C lines correspond to
the dry (sand) and wet (blue) columns. Each shows the required landing
distance and remaining LDA, with shortfalls in red. The highlighted column
drives the active check and the report.
Only a departure start with declared distances in the selected direction can
be selected. Required distances round up to whole metres
and margins round down. Checks use unrounded values.

This is an unofficial planning helper. It is not an AFM, OM-C, POH, dispatch
release, or go/no-go authority. The pilot must verify all outputs against the
current aircraft documents, published runway data, NOTAMs, weather, and local
procedures.

## Features

- Weight and balance calculation from empty aircraft data, crew, passenger,
  baggage, upholstery, and fuel.
- AFM mass/CG envelope check with a chart showing departure and landing points.
- Departure and arrival performance panels using pressure altitude, ISA
  deviation, surface condition, runway distances, wind, and OM-C factors.
- METAR and TAF fetch/parse helpers for weather minima review.
- Runway requirement visualisation for take-off and landing.
- Printable PDF snapshot laid out as two A5 panels on A4 landscape, intended to
  fold into a kneeboard. Departure is on the left and arrival on the right.
  Each panel includes its runway margin, inputs, performance summary, weather
  checks and raw reports. With optional M&B, the loading table is on the left
  and the CG envelope is on the right.

## Calculation Methods

### Weight and balance

The app sums mass and moment for the empty aircraft, upholstery, pilot,
passenger, baggage, and fuel. Fuel mass is calculated from the selected AFM
fuel density: 0.72 kg/L for AVGAS 100LL or UL91, and 0.75 kg/L for Mogas
SP95/SP98/E5. It then calculates:

- Take-off mass and CG with fuel.
- Landing/no-fuel mass and CG.
- Fuel, baggage, mass, and CG limit checks.
- Point-in-polygon checks against the AFM mass/CG envelope in
  `data/performance.json`.

The envelope currently uses the AFM points shown in the app:
430 kg / 720 mm, 500 kg / 720 mm, 630 kg / 800 mm, 630 kg / 860 mm, and
430 kg / 860 mm.

### Pressure altitude and ISA deviation

Pressure altitude is estimated as elevation in ft + (1013.25 − QNH in hPa) × 30.
The 30 ft/hPa conversion is an app approximation. AFM §1.4.2 defines standard
temperature as 15°C minus 2°C per 1,000 ft of pressure altitude. Subtract this
temperature from the actual OAT to obtain ISA deviation.

### AFM performance interpolation and charts

Source: Elixir Full Glass Cockpit AFM 0001493 Ed.01 Rev.04, March 27, 2026.
All 48 metric entries for a level hard surface at 630 kg match the no-wind
tables for takeoff (§5.3, p. 5-3) and standard landing (§5.7.1, p. 5-9).
The 5° steep approach is excluded. In each table, the app interpolates
linearly across ISA, ISA+10 and ISA+20 at each bounding altitude, then across
the bounding rows (0, 2,000, 4,000, 6,000 ft). Climb uses the separate §5.5
table. Below ISA the table calculation retains the ISA column without cold
credit. This is an app convention. The AFM graphs also depict colder conditions.

After a calculation, open **AFM charts · Run & distance**. The redraws follow
pp. 5-4, 5-5, 5-10 and 5-11. The trace runs from OAT to the pressure-altitude
line, across to zero wind, along the wind correction, then to the metre scale.

- **AFM paper · Actual OAT + full component** opens by default for both
  phases. It reads the bounding altitude lines at constant actual OAT,
  interpolates by altitude and uses the full runway wind component.
- **Paper · Actual OAT and OM-C wind** uses the same temperature method with
  the school’s wind factors.
- **App** uses the table calculation, ISA floor and OM-C wind.

Print / PDF follows the selected trace. Changing the trace leaves the runway
check unchanged. All graphs show hard-runway distances before OM-C distance
multipliers.

The lines use the tabulated anchors and approximate endpoints digitised from
the Rev.04 figures. The graphs use separate wind factors for each metric.
These are approximate ratios read from the printed guide lines, interpolated
piecewise in knots. The AFM does not publish exact numerical wind multipliers.
The trace and the calculation use the same ratios. A partial trace stops at
the first chart edge or end of the applicable wind guide. A red × marks
the last supported point. It gives no final reading. Chart selection and
printing never change the distance check.

#### Headwind beyond the chart

The AFM tables are for no wind. If the app's headwind correction takes either
metric below the printed scale or beyond the available wind guide, the app
uses the **no-wind table reference** for both run and distance for that phase.
It applies surface and OM-C runway factors as usual. This is an app reference,
not a published wind correction. No credit is taken from the chart edge.
Reported wind, crosswind, wind warnings and the other phase are unchanged.
A full-wind paper trace can stop even when the app's 50% headwind correction
is still within the chart.

The app withholds the phase check for unsupported tailwind corrections,
pressure altitude above 6,000 ft, or a deviation at the lookup altitude
below ISA−20°C or above ISA+20°C. Verify performance independently.

#### Pressure altitude below zero

High QNH can produce a negative pressure altitude. The AFM tables and charts
start at 0 ft. The app keeps the computed PA and corresponding ISA deviation
in the input panel. It shows a separate **0 ft reference only** for distances,
climb, margins and traces. For that reference it keeps the OAT, recomputes the
deviation relative to 15°C and applies the usual table and chart rules. The
paper trace uses actual OAT. No data are extrapolated below the AFM range.

This is an app convention. The AFM does not specify performance at negative
PA. Verify independently. A small note shows the actual PA and the 0 ft
reference. A negative PA alone does not trigger a caution. Runway shortfalls,
wind cautions and out-of-range inputs retain their usual alerts.

#### Worked-example comparison

All four examples are at 2,000 ft PA. Apply the indicated wind directly to
the graph, without halving it again. Distances are metres before OM-C factors.

| AFM page | OAT | Headwind | AFM illustration | Previous estimate | Revised estimate |
| --- | ---: | ---: | ---: | ---: | ---: |
| 5-4 Takeoff run | 15°C | 4 kt | 270 | 267.5 | 267.5 |
| 5-5 Takeoff distance | 15°C | 2 kt | 520 | 502.2 | 514.0 |
| 5-10 Landing run | 25°C | 4 kt | 220 | 232.2 | 219.4 |
| 5-11 Landing distance | 25°C | 4 kt | 545 | 542.6 | 545.0 |

For example, the takeoff distance table gives 522 + 0.4 × (564 − 522) =
538.8 m at ISA+4°C. The digitised 2 kt headwind factor is 0.954, giving
514.0 m versus the illustrative 520 m. The residual is unresolved. Verify
against the original manual. Tests record the differences, not an approved
error tolerance.

**Print / PDF** creates one A4 sheet for the selected phase, with both graphs
sized in PDF points to match the AFM. Use actual size (100%), disable fit to
page and browser headers, and measure the 50 mm check line. Check that the
paper chart itself has also been printed at original scale.

### Surface factors

Surface condition changes the ground-run portion first. The app preserves the
airborne segment by splitting total distance into:

`airborne segment = AFM distance - AFM ground run`

Then it applies the configured surface factor to the ground run and adds the
airborne segment back. Current surface factors are:

- Paved dry: take-off 1.0, landing 1.0
- Paved wet: take-off 1.0, landing 1.0, treated as wet landing
- Grass dry: take-off 1.2, landing 1.2
- Grass wet: take-off 1.3, landing 1.6, treated as wet landing

### Wind correction

The app resolves wind into headwind/tailwind and crosswind using runway true
heading. METAR/TAF winds are treated as true. `VRB` wind is treated as full
tailwind for performance and crosswind is not assessed.

Performance correction uses the OM-C accountable wind component:

- Headwind credit: 50% of reported headwind component.
- Tailwind penalty: 150% of reported tailwind component.

App wind limits are 14 kt headwind and 10 kt tailwind for the accountable
component. Individual guide curves or chart axes may end earlier. The AFM
recommended tailwind maximum remains 5 kt (§5.9.2). A visible guide curve
does not establish permission to operate in that wind.

### OM-C runway factors

Egnatia Aviation Operations Manual, Part C §1, p. C-5 (page revision OCT22
in the AUG26 file). The takeoff base is the AFM distance over 50 ft after
surface and wind correction, before OM-C distance factors. The app assumes
a level runway at the 630 kg reference mass. Check slope and mass separately.

- Without a stopway or clearway, TORA ≥ 1.25 × AFM TODR.
- When TODA or ASDA exceeds TORA, the app uses the stopway/clearway method.
  All three checks must pass. TORA ≥ AFM TODR, TODA ≥ 1.15 × AFM TODR,
  and ASDA ≥ 1.30 × AFM TODR.
- Landing dry: LDA >= AFM LDR dry / 0.7.
- Landing wet: LDA >= AFM LDR wet x 1.15 / 0.7.

The UI keeps both dry and wet landing values visible. The active landing check
uses the selected arrival surface/weather condition.

### Weather helpers

The Weather tab links to the official EMY/HNMS aviation chart page and the UK
Met Office surface pressure analysis and forecast charts for wider synoptic
context.

METAR and TAF parsing is intentionally limited to fields useful for quick
cross-checks: wind, visibility, cloud ceiling, temperature, QNH, and forecast
groups where parseable. The app checks parsed values against the selected OM-C
weather minima profile and flags values needing review.

IFR arrival minima, published approach minima, RVR, NOTAM effects, runway state,
and operational judgement remain outside the parser and must be verified from
authoritative sources.

## Data Files

- `data/aircraft.json` - registration-specific empty mass, CG, and upholstery
  data used to build the registration dropdown.
- `data/fuel-types.json` - approved fuel grade labels and densities used to
  build the fuel type dropdown.
- `data/loading.json` - loading defaults, seat arm options, baggage arm, and
  fuel arm.
- `data/performance.json` - digitised AFM performance tables, wind correction
  factors, surface factors, CG envelope, and aircraft limits.
- `data/runways.json` - runway presets used by the app.
- `data/weather-minima.json` - editable OM-C VFR/IFR weather minima used by
  the METAR/TAF cross-checks.

## Project Structure

- `index.html` - page markup and app shell.
- `css/main.css` - visual styling.
- `js/charts.js` - AFM graph scales, tracing, zoom and print.
- `js/app.js` - application logic, calculations, charts, local storage, weather
  parsing, and PDF export.
- `favicon.svg` - app favicon and header logo.
- `weather/` - local weather-related support files, if present.

## Running Locally

The project intentionally has no build step. Serve the repository with any
static file server, or use a GitHub Pages deployment. Keep paths relative, such
as `./css/main.css`, `./js/app.js`, and `./data/*.json`, so it works from a
GitHub Pages project URL.

The scheduled `update-weather.yml` GitHub Actions workflow downloads METAR and
TAF reports from the documented NOAA/NWS AviationWeather `/api/data/metar` and
`/api/data/taf` endpoints every hour and half-hour. It force-publishes only
`data/weather.json` to a dedicated `weather-data` branch, preserving an existing
product when its update times out or returns no report. Keeping these automated
commits off the Pages source branch prevents each weather refresh from triggering
a new site deployment.

On demand, the browser checks the Pages project's weather-data branch
(or the LXR-Perf-Tool branch snapshot on non-Pages hosts), the local snapshot,
then the direct AviationWeather JSON API. Requests time out after 4.5 seconds
per source. Browsers may block the direct API. No public CORS relay is used.
Paste a single raw report from a trusted briefing if needed.

The app checks station and report timestamps, using each snapshot product's own
fetchedAt to resolve the month. METARs older than 90 minutes and expired TAFs
are rejected. **Fetch METAR** fills wind direction, sustained speed, OAT and
QNH together. Check local conditions and gusts before tapping **Calculate**.
Incomplete reports and failed requests leave inputs unchanged. Edits made
while a fetch is in progress take priority. Linked landing fields follow takeoff.
The browser and weather updater use each preset's `metarStation` from
`data/runways.json`, defaulting to the runway airport. Weather checks use that
station's METAR and TAF even when it differs from the runway airport. METAR
wind checks use the editable fields and selected runway heading. Verify actual
conditions at the runway independently. Pasted METARs offer a separate apply button.
Always verify against current approved sources.

### Reliable free weather scheduling

GitHub documents scheduled workflows as best-effort: runs can be delayed during
high load and some queued jobs can be dropped. Changing the minute in the cron
expression can reduce contention, but cannot make a GitHub-hosted schedule
reliable. The recommended free setup is therefore to keep the existing schedule
as a fallback and have [cron-job.org](https://cron-job.org/) call this workflow's
[`workflow_dispatch` endpoint](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
at minutes 25, 29, 55, and 59. The paired attempts on either side of each
half-hour boundary help catch Aviation Weather API data that is published later
than expected. In the cron-job.org job form, enter each part in its own field—do
not paste the whole HTTP example into **Request body**:

- **URL:**
  `https://api.github.com/repos/luke11brown/LXR-Perf-Tool/actions/workflows/update-weather.yml/dispatches`
- **Request method:** `POST`
- **Request body:** `{"ref":"main","inputs":{"source":"cron-job.org"}}`
- **Headers:** add the following four key/value rows:

  | Key | Value |
  | --- | --- |
  | `Authorization` | `Bearer YOUR_FINE_GRAINED_TOKEN` |
  | `Accept` | `application/vnd.github+json` |
  | `X-GitHub-Api-Version` | `2022-11-28` |
  | `Content-Type` | `application/json` |

The token goes in the **Value** column of the `Authorization` row, after the
word `Bearer` and one space. For example, if GitHub displays a token beginning
with `github_pat_`, the row is `Authorization` / `Bearer github_pat_...`. The
request body must contain only the one-line JSON value above—no URL, header
lines, or `POST` prefix.

Create a fine-grained token restricted to this repository with only **Actions:
Read and write**, store it in cron-job.org's `Authorization` header value, and
replace `main` if the repository's default branch has another name. Configure
retries for non-2xx responses. A successful dispatch returns HTTP 204; the
workflow run name then identifies `cron-job.org` as its source. Do not put the
token in this repository, a query string, or the request body.

This approach remains free for the current public-repository workflow, uses the
same tested updater and publishing path, and avoids depending on GitHub's cron
queue for the primary trigger. It does not make aviation weather authoritative:
continue to check the displayed report age and verify operational weather from
an approved source.

## Development Notes

- Keep aviation data changes in JSON where possible rather than hard-coding
  values into UI logic.
- When changing calculation methods, update both `js/app.js` and this README so
  the documented method stays aligned with the implementation.
- Run a quick syntax check after JavaScript edits:

```powershell
node --check js/app.js
node --check js/charts.js
node --test scripts/*.test.mjs
```
