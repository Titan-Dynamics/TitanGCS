# LRH Dashboard

Titan Planner (TP): `Controls/LRHDashboard.cs`, `Controls/PPS/*`, `Controls/TrendChart.cs`. Ours is a plugin the app comes with, off until it is turned on: `packages/plugins/examples/lrh-dashboard` (docs/plugins.md). Tests: `packages/plugins/test/lrh-sums.test.ts` (sums.test: every test of TP's `MissionPlannerTests/Controls/PpsTests.cs` by its name, and more), `packages/plugins/test/lrh-dashboard.test.ts` (dashboard.test: the page, the sampling, and the plugin against a made-up app), `apps/desktop/tests/plugins.spec.ts` (plugins.spec).

| TP | Ours | Proof |
|---|---|---|
| Tabs Live, Bingo, PPS; Load PPS, Clear PPS | its own screen in the list at the left; `index.js`, `view.js`, `page.js` | dashboard.test; plugins.spec |
| P-LRH-01: eight charts of 60 s, four samples a second, their colors, least heights and axes | `flight.js`, `view.js` | dashboard.test (window, axis, reset, units); plugins.spec; looked at, dark and light |
| Range left from the last minute's mAh/km, distance to home, margin, time left | `calc/range.js` | sums.test |
| Banner: green, amber under 1.3 times the way home, red and flashing under 1 | `rangeVerdict`, `view.js` | sums.test; green looked at |
| The logo, orange and pulsing at a margin of 0 (MO MODE) | `view.js` | white looked at; plugins.spec: marked at a margin of 0 |
| P-LRH-02: battery, voltage, bingo and slack at each waypoint; point of no return; wind; climbs; loiters | `calc/bingo.js`, `calc/aircraft.js` | sums.test; dashboard.test (banner); plugins.spec (the table) |
| The route, its curves into spline and arc waypoints included | `calc/route.js`, `calc/curves.js` | sums.test: the same as the app's own (`core/mission/profile.ts`), to the last digit, over 4000 made-up missions |
| Pack voltage by chemistry, cells, parallel, resistance; live resistance from steps of the throttle | `calc/battery.js`, `calc/resistance.js` | sums.test |
| The vehicle's mission while connected, else the PLAN screen's | `index.js` | dashboard.test (both); plugins.spec (the vehicle's) |
| P-LRH-03: load an export, header, power against airspeed, comparison in 10 s of steady flight | `calc/pps.js`, `calc/delta.js` | sums.test; plugins.spec (load, chart) |
| Settings of the Bingo tab, and the last export | the plugin's own settings | dashboard.test; plugins.spec (after a start) |

On a flying plane: setup-pages.sitl.spec, the distance home and the banner with range enough, close and short. It passed while the dashboard was a window of the app, and has not been run since it is a plugin.

## Bugs in TP fixed here

- `LRHDashboard.cs` UpdateBingo took home off the waypoint number for every autopilot; only ArduPilot counts home. `calc/aircraft.js`.

## Different

- TP reads the last export again from its path. A page can't read a file nobody picked, so the text is kept in the plugin's settings.
- A plugin has no window of its own, no key and no place in Tools: it is a screen of its own. As a window of the app it had Ctrl+L.
- The eighth chart, MAVLink packets down and up a second, is the link's quality in % instead: a plugin is not told the link's counts.
- The mission is read from the vehicle as Bingo is opened with an export, and again after the vehicle took another one or Read Mission is pressed: a plugin can't see the mission the app already has.
- In the browser and on Android a plugin's page has no script, so the export is pasted instead of picked.
