# Ottawa Collision Explorer

A research-grade traffic collision analysis tool for city planners, built on Ottawa's Open Data portal.

## Features

- 🗺 Interactive Leaflet map with collision markers colour-coded by severity
- 🔍 Address/intersection search (Nominatim geocoding)
- 📍 Click-anywhere-on-map querying with adjustable radius (250m / 500m / 1km / 2km)
- 📊 Live stats panel:
  - Total / Fatal / Major / Minor KPIs
  - Severity breakdown pie chart
  - Year-over-year trend line (2017–2024)
  - Collision type horizontal bar chart
  - Road/weather conditions breakdown
- 🔄 Live data from City of Ottawa Open Data ArcGIS API

## Data Source

City of Ottawa – Traffic Collision Data (2017–2024)  
https://open.ottawa.ca/datasets/146fb790d2ce4357b8f9651b797dd7d3_0

---

## Local Development

```bash
npm install
npm run dev
```

Open http://localhost:5173

## Deploy to Cloudflare Pages

1. Push this folder to a GitHub repository.
2. In Cloudflare: Workers & Pages → Create → Pages → connect the repo.
3. Build settings: build command `npm run build`, output directory `dist`.
4. The data proxy (`functions/api/collisions.js`) and your login (`functions/_middleware.js`) deploy automatically from the `functions/` folder.
5. Login settings go under Settings → Variables and Secrets (Production): `LOGIN_USERNAME`, `LOGIN_PASSWORD`, `SESSION_SECRET`. Redeploy after changing them. A sign-in lasts 1 day from when you sign in (`SESSION_DAYS` in `functions/_middleware.js`); changing `SESSION_SECRET` signs everyone out at once. The small **Log out** link in the header (next to Theme) signs out that browser only (a POST to `/logout`, handled by the same file; it does nothing under `npm run dev`, which has no login). The sign-in page matches the app (brand, fonts, and the dark or light theme the visitor last picked) and loads nothing from other sites.

---

## Project Structure

```
src/
  main.jsx        # React entry point
  App.jsx         # Main layout, search, radius controls
  CollisionMap.jsx # Leaflet map component
  StatsPanel.jsx   # Charts and KPI sidebar
  utils.js         # API fetching, geocoding, label helpers
  index.css        # Global styles
index.html
vite.config.js
package.json
functions/
  api/collisions.js   # data proxy (Cloudflare Pages Function)
```


## Data and basemap

- **Data:** City of Ottawa "Traffic Collisions by Location 2017-2024 (excluding 2023)" ArcGIS layer, reached through the proxy in
  `functions/api/collisions.js`. If the service is renamed again, update `ARCGIS_BASE` there.
- **Basemap:** CARTO Positron (light theme) / Dark Matter (dark theme), sharp at every zoom and in high-DPI, on the live map and the
  report map. It needs a free key from https://www.carto.com/basemaps/apikey/ set as the build variable `VITE_CARTO_KEY`
  (Cloudflare Pages: Settings > Variables and Secrets, then redeploy; locally, copy `.env.example` to `.env.local`).
  Keep the key out of the code. In CARTO's dashboard, restrict it to your site's domain. Check CARTO's terms and the monthly limit for your use.
  Without a key, or if CARTO won't load (wrong key, limit used up), the app falls back to Esri's gray canvas (keyless, but its tiles
  stop at zoom 16, so it looks soft when zoomed in), and from there to OpenStreetMap. Tile addresses are in `src/basemap.js`.
  Real CARTO tiles are requested to zoom 18 and enlarged beyond that, as in CARTO's own example. If the map ever shows Esri-style tiles
  instead, open the browser console: a warning says CARTO didn't load. The usual causes are a mistyped key (keys are case-sensitive), or website
  restrictions that don't list your exact host (`example.com` and `www.example.com` are different).

## Tests
`npm test` runs 85 checks of the selection and export logic against a simulated ArcGIS server and an independent
"answer key" (different math from the app): radius (true circle), polygon (as drawn on the map), same-Geo_ID
out-of-area records, filters, location exclusion, nearby-match, paging beyond 10,000 records, and CSV contents.


## Excel export

"Export Excel" saves exactly the collisions the app is showing (the same filtered selection as the map, Statistics tab and report), in four sheets:

- **Summary**: the same three tables as the print report.
- **Severity Patterns**: see below.
- **Collisions**: every selected collision, one row each, with every field the City returns (including fields that are blank in some records), as an Excel Table named `Collisions`, with "Outside Selection" and "Nearby Location" (the location the app matched an unnamed collision to, within 30 m), then the map point (Point Longitude, Point Latitude), then **calculated columns** (darker headers): Classification Group, Injury Level, Severity, Injury, Serious, Collision Type, Location Type, Location Key, Pedestrian, Cyclist, Lighting Group, Weather Group. These are formulas.
- **Lookups**: the rules the calculated columns use, one small table per raw field (every value that appears in the data and what the app makes of it), plus the severity and location rules in words. The calculated columns read them with INDEX/MATCH on the table columns (a bare table name in a formula gives #NAME? in Excel). Change a Result there and every column, table and chart follows.

**Every number in Summary and Severity Patterns is a formula** on the Collisions table (`COUNTIFS(Collisions[Severity],"Fatal",...)`), so any cell can be traced to the rows it counts. Summary also has, to the right of the printed area, each location's key and its count by collision type, which the "Most Frequent Type" formula reads. Formulas are saved with the app's results, so the file shows numbers even where nothing recalculates, and Excel recalculates everything on opening. The formulas use only functions in every Excel since 2007 (COUNTIFS, INDEX/MATCH, IF, ROUND, MID): no TEXTJOIN, XLOOKUP or array formulas.

**Accuracy check:** `tests/excelRecalc.test.js` has LibreOffice recalculate every formula from scratch and checks each one equals the app's own number, on realistic, large and deliberately awkward data. It runs where LibreOffice and Python (`uno`, `openpyxl`) are installed and is skipped elsewhere; the scripts are in `tools/`.

Geo_ID is stored as text so leading zeros survive. The Excel library (exceljs) loads only when the button is used. The "Save as" dialog works in Chrome, Edge and Opera; other browsers download to the default folder.

## Header and Study Area card

The header holds only the app name (left) and Share & Save, Theme and Log Out (right), so it stays one slim row in every mode. The study area is set up in the **Study Area card** at the top left of the map: an address search (Enter or Search places a Point Radius there), the three modes (Street Corridor, Custom Area, Point Radius), and below them only the chosen mode's controls: the corridor list and width, the Custom Area's Redraw and Clear, or the Radius presets and custom distance. The ▴ button collapses the card to one line ("Study Area · Street Corridor"), remembered in the browser. The map's zoom buttons are at the bottom right.

## Labels

Controls are named for what they are, in Title Case: the **Study Area** buttons (Street Corridor, Custom Area, Point Radius), the **Radius** distances, the filter groups (Year, Severity, Impact Type, **Road Users**, **Map Display**: Heat Map and Circles), and the side panel tabs **TIA Screening**, **Statistics** and **Locations**. Helper text stays in ordinary sentences.

## Wide side panel

On wide windows a small tab on the panel's left edge, halfway down (‹ / ›), switches the side panel between its normal width (340 px) and about half the window (560–900 px). The choice is remembered in the browser; on narrow windows the panel slides over the map as before and the tab is hidden. The map resizes with it. In the wide panel:

- **TIA Screening**: the location cards in two columns, with full names.
- **Stats**: the six headline numbers in one row; the year trend; then the two Severity Patterns charts side by side under their All / Intersections / Mid-block switch. (The separate collision-type count chart was removed: Severity by Collision Type shows the same types with *n*.)
- **Locations**: a table (location, type, collisions, fatal, major, minor, injury level unknown, PDO, % injury), sorted by clicking any heading (again to reverse); excluded locations stay at the bottom. Click a row to highlight it on the map and list its collisions.

## Severity patterns (Statistics tab and Excel)

The Statistics tab ends with **Severity Patterns**, switchable between **All**, **Intersections** and **Mid-block** (the City's naming: "A @ B" is an intersection, "A btwn B & C" or a Geo_ID starting "__" is mid-block; collisions with no location count under All only):

- **Severity by collision type**: one 100% bar per type, in the map's severity colours, with *n* and the share that were serious.
- **Serious-injury rate by lighting and weather**: Daylight, Dawn or dusk and Dark (the City's `Light` codes; it has no "artificial" codes, so dark is one row) against Clear, Rain, Snow or ice (snow, freezing rain, drifting snow) and Other (wind, fog, other). Shaded on the heatmap's yellow-to-red ramp from 0% to the highest rate shown. Cells with fewer than 10 collisions show "–". Collisions with unknown or "other" lighting, or unknown weather, are left out and counted in a note.

"Serious" = fatal or major injury; injuries recorded without a level are not counted as serious. The logic is in `src/severityCharts.js`.

The Excel export has a **Severity Patterns** sheet with the same three blocks. Each has the type table with a **native Excel 100% stacked bar chart** beside it, which reads the table's cells (edit a number, colour or title in Excel as usual), and the lighting × weather rates with an Excel **colour scale** (conditional formatting) next to a table of the collision counts. ExcelJS cannot write charts, so `src/xlsxCharts.js` adds the chart parts to the finished file. Every number in this sheet is a formula too, including the "minimum collisions for a rate" (cell B5, default 10). Checked by tests, in LibreOffice and with openpyxl; not yet opened in Microsoft Excel itself.

## Shareable link and last session
The address bar always holds the current selection, filters and excluded locations (for example `?m=radius&c=45.4215,-75.6972&r=250`), plus **where the map is** (`&v=lat,lng,zoom`) and **how collisions are drawn** (`&d=heat` or `&d=circles`, with `&b=severity` for the severity heat map; the usual dots and icons add nothing). A link opens at the same view instead of re-framing the area. "Copy Link" copies it. The same state is remembered in the browser and offered as "Restore" on the next visit. The **colour theme is not part of a link**: it is a personal setting kept in the browser, so a shared link opens in the reader's own theme. Links made before the view and map style existed still open and frame the area as before. `functions/_middleware.js` keeps the link intact through the login page.

## Look and layout
- **Light / dark theme:** the sun/moon button in the header; the choice is remembered. Colours live in `src/theme.css`.
- **Narrow windows (under 1100 px):** the statistics panel becomes a slide-over opened with the "Statistics" button on the map.
- **Filters:** Year and Impact Type are dropdowns with checkboxes; selected chips are filled and show a ✕. A new selection starts on the **last 5 years of data**. The Year button names the years themselves, as ranges (2019–2024; 2023 is not in the City's data, so 2022 and 2024 count as next to each other), "All Years" with no filter, and a count ("4 Years") for more than three separate pieces; Impact Type reads "All Types", up to two names, or a count. After Deselect All they read "Choose Years" / "Choose Types" (the same years the TIA Screening tab uses, so 2019–2022 and 2024 while the City has no 2023), which also applies to the map, the stats, the report and the Excel export. The Year dropdown has a **Last 5 years** shortcut. In both dropdowns "All" is shown as every box ticked: untick a box to leave it out, tick them all (or press **Select All**, or the ✕ on the button) to go back to All. **Deselect All** empties the ticks so you can pick just the few you want: nothing is filtered until you tick the first box, which then becomes the whole filter (a filter that hides everything is never applied), and closing the menu without picking leaves the filter as it was. The Locations tab uses the same Select All / Deselect All wording. Shared links, saved settings and the last-session restore keep the years they were saved with.
- **Locations tab:** tick or untick locations to include or exclude them from the map, stats, report and export. The list follows the map filters; excluded locations stay listed so they can be put back.
- **Print report:** accent rule under the title, and a footer with the data source and "Page X of Y" (page numbers need a recent Chrome or Edge).
- **Report preview theme:** the on-screen preview of the report follows the app's light or dark theme (colours are variables in `REPORT_THEMES` in `src/ReportPage.jsx`). Printing and saving as PDF are always black on white.
- **Pedestrian and cyclist symbols:** collisions involving a pedestrian or cyclist are drawn as simple line figures (`src/icons.jsx`, shared by the map and the legend) in the severity colour with a thin white outline, no glow. Both shown together when both were involved.
- **Pedestrian and cyclist columns:** in the "All Locations" summary tables (report and Excel) these columns count collisions that are already in the Collisions total. They are never added to it, and a collision involving both is counted once in the total and once in each column. A note under each table says so. Tests: `tests/reportTables.test.js`.

## Corridor selection
The app opens in **Street Corridor** mode, ready to draw. The **Study Area** buttons offer, in order, Street Corridor, Custom Area (a drawn polygon) and Point Radius. Searching an address switches to Point Radius. In corridor mode, click along a street, and double-click to finish the line (the double-click is the last point). Use **Add Corridor** for more lines; the records are the union of all lines, so nothing is counted twice. Drag a point to move it, click a midpoint to add a bend, right-click a point to remove it.

- **Corridor width** is the total width (30 / 50 / 100 m or custom, 10 to 500 m), centred on the line. As with Point Radius and Custom Area, every collision that shares a location ID with one inside the corridor is included too (flagged "outside area, same location ID"), so a location is never cut in part; there is no switch for this.
- Line ends are cut square where you stop; bends are rounded.
- Corridors work with the share link, the settings file, the last-session restore, and the Excel summary. The geometry is in `src/corridor.js` and is tested against an independent great-circle calculation (`tests/corridor.test.js`).

## Map in the PDF report
The report has an **Include map** checkbox in its toolbar (remembered between visits). The map is drawn by `src/staticMap.js`: Esri light-gray tiles, the selection area (circle, polygon or corridor bands), the collisions coloured by severity, a legend, north arrow, scale bar and the Esri credit. It is framed to the selection, so it looks the same on any screen. If the basemap tiles cannot be loaded, the map is still drawn (dots and area on a plain background) and the caption says so. Tests: `tests/staticMap.test.js`. Next to the checkbox, **Heatmap / Points** chooses the style (remembered between visits; Heatmap to start with). Heatmap shows where collisions are concentrated. A second option, **By frequency / By severity** (remembered; By frequency to start with), chooses what the heat is made of: **By frequency** counts every collision the same (frequency); **By severity** uses EPDO factors (equivalent property-damage-only): fatal 100, major injury 100, minor/minimal injury 10, property damage only 1, so one fatal counts as 100 property-damage collisions. Injuries of unknown level count as minor; non-reportable and unclassified count as property damage only. The map key and caption always say which is shown, so a printed report is unambiguous. The live map's heatmap has the same switch in its legend box; there, full red is set from the busiest ~25 m cell in the data shown (`heatPeak`), so busy and quiet intersections are told apart. The factors are in `EPDO_FACTORS` in `src/heat.js` and are the weights given for TAC's 2010 *National Guidelines for the Network Screening of Collision-Prone Locations*, as quoted in Duckworth et al. (Alberta Transportation, TAC 2011 conference paper). The guideline itself has not been checked, and other agencies use other factors (that paper also lists 40/40/3/1, from Alberta cost proportions). Change `EPDO_FACTORS` to match your own agency's. Its colours are a pale-yellow-to-deep-red ramp (`HEAT_GRADIENT`), relative to the area shown: deep red is the busiest spot of that selection, so it reads the same for 5 collisions or 500. The blobs are added up as decimal numbers (not as canvas opacity, which is 8-bit and left visible rings once many faint blobs piled up) and the busiest pixel is then set to the top colour. It is drawn in `src/heat.js`, on its own canvas so the map image can still be exported. Tests: `tests/heat.test.js`. It is not in the Excel export.

## TIA Screening tab

The tab opens with a compact title block: **TIA Collision Screening** and the guideline it checks against (City of Ottawa TIA Guidelines (2026)), the number of locations flagged out of all locations with a bar showing the share, and the years of data used (with a note when the City has not published a year).

The side panel opens on **TIA Screening**, which screens locations against the collision criteria in the City of Ottawa's Transportation Impact Assessment (TIA) Guidelines (2026). The tab says so at the top, in an accent-coloured "City of Ottawa TIA Guidelines (2026)" line above the result. The tab checks every location (intersection or mid-block segment, as the City classifies it) against four criteria within the most recent years of data, and lists the locations that meet any of them, most criteria first. Click a location to see its counts and to zoom the map to it.

| Criterion | Rule |
|---|---|
| VRU | Any collision involving a pedestrian or cyclist |
| Fatal/Major | Any fatal or major-injury collision, from `Max_Injury`. Minor and minimal injuries are counted and shown but do not flag |
| Impact | 5 or more head-on ("approaching"), angle or turning-movement collisions, **of any one type** |
| Rear/Side | 10 or more rear-end or sideswipe collisions, of any one type |

- **Window:** the last 5 years **of data**, not the last 5 calendar years. The app reads which years the City's layer has (the distinct `Accident_Year` values, once at start-up) and takes the newest 5. With no 2023 in the layer, that is 2019–2022 and 2024, and the panel says it skips 2023. If the service can't list the years, the years of the selection are used instead (skipping the known gap in `KNOWN_MISSING_YEARS` in `src/screening.js`) and the panel says so. The window length is fixed at 5 (the thresholds are written for 5), so there is no selector.
- **Counting:** every impact type is counted on its own, so 5 angle collisions flag but 3 angle + 2 turning do not.
- **Filters:** the map filters (severity, type, involvement, or a year selection other than the last 5 years of data) do not apply to this tab, because the rules need every collision at a location. Locations excluded on the Locations tab are left out.
- **Tests:** `tests/screening.test.js` covers each threshold edge (4 vs 5, 9 vs 10), the window edges (including jumping over the missing 2023), grouping and ranking, and compares everything against an independent calculation on synthetic data.

## Injury levels

Severity everywhere in the app (map colours, filter, legend, Stats, TIA Screening, report and Excel summary tables) comes from one function, `collisionSeverity()` in `src/utils.js`. It uses the City's `Max_Injury` column, the highest injury level in the collision, together with the classification:

| Shown as | When |
|---|---|
| Fatal | `Max_Injury` is fatal, or the classification is fatal |
| Major Injury | `Max_Injury` is major |
| Minor/Minimal Injury | `Max_Injury` is minor or minimal (grouped for reporting) |
| Injury (level unknown) | classified as an injury, but `Max_Injury` is blank or not readable. Only offered when some collision needs it |
| Property Damage Only / Non-Reportable / Unknown | from the classification |

- If `Max_Injury` and the classification disagree, the more serious one wins.
- Only `Max_Injury` is used for reporting. The `num_of_major`, `num_of_minor` etc. counts are not used.
- The raw data is not changed: the Excel Collisions sheet still carries every raw column.
- `Max_Injury` is read by its words ("Major", "03 - Major", "MAJOR INJURY"). A bare number is not guessed at. If values can't be read, or the column is missing, the TIA Screening tab says so and lists them.
- Old shared links with the severity "Non-fatal Injury" open as Major + Minor/Minimal (+ level unknown).
- Tests: `tests/severity.test.jsx`.

### Heatmap on both maps, and Circles

The live map's heatmap and the report's heatmap are drawn by the same code (`drawHeat` in `src/heat.js`; the live map lays it on a canvas with `src/HeatCanvasLayer.js`, which replaced the leaflet-heat add-on and its CDN download). Each collision's blob reaches about 35 m on the ground (`HEAT_CORE_M` 20 m + `HEAT_BLUR_M` 15 m), whatever the zoom, so the two maps look alike at the same scale. Blobs are added up as decimals and the busiest spot is always the top colour, at any zoom. Under a heatmap the report map shows only the dashed outline of the selection area (no yellow tint, which read as low heat).

**Circles** (live map chip, and the report's Heatmap / Circles / Points choice) draws one circle per location (`src/circles.js`). Circle AREA is proportional to the number of collisions at the location, and its colour is the most serious collision there. Locations are the same groups the Locations tab and the report tables use (`getAllLocations`, including the 30 m nearby-match rule), so a circle's number always equals that location's count in the tables. Collisions that belong to no location and are not near one cannot be placed; the report caption and the live key say how many. Circles are not weighted by severity and are not affected by the Heatmap's By frequency / By severity switch. Tests: `tests/circles.test.js`, `tests/heat.test.js`.

### Colour themes

The header's **Theme** button picks between two colour schemes: **Graphite and teal** (dark, the default) and **Sand and teal** (light). The choice is remembered in the browser; a small script in `index.html` applies it before the page paints, so there is no flash of the other theme. (An older saved "dark", "espresso" or "spruce" opens as Graphite, and "light" as Sand.) Each scheme is a block of CSS variables in `src/theme.css` (`:root[data-scheme="<id>"]`, with Graphite also the plain `:root` default) and an entry in `src/themes.js`, which also says whether it is dark or light; the map tiles and the report preview follow that mode. To add a scheme, add both and run the tests: `tests/themes.test.jsx` checks that every variable is defined, that the picker swatch matches the real colours, and that text, dim text and the accent are readable (WCAG AA, 4.5:1). Accents are kept away from the colours that carry meaning (severity red, orange, yellow, and the pedestrian and cyclist green). The report preview has a palette per scheme (`REPORT_PALETTES` in `src/ReportPage.jsx`) built from the same page colour and accent, so it matches the app; a test checks they stay in step with `theme.css`. Printing is still black on white.
