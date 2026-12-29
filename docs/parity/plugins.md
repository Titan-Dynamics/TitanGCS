# Plugins

Rows P-PLG-01 to 03, P-FLY-08, P-HUD-12, P-UP-02. Read in Titan Planner: `Plugin/Plugin.cs`, `Plugin/PluginLoader.cs`, `Plugin/PluginUI.cs`, `MainV2.cs` (PluginThread), `Plugins/**`.

Ours: `packages/plugins`, `packages/ui/src/plugins`, `packages/core/src/host/plugins.ts`, `packages/services/src/plugins`. How it runs, and the guide: `docs/plugins.md`.

- **unit**: `packages/plugins/test/plugins.test.ts` (25), `packages/services/test/plugins.test.ts` (5), `packages/core/test/dashboard/dashboard.test.ts` (a plugin's values)
- **e2e**: `apps/desktop/tests/plugins.spec.ts` (3), the built app with a made-up vehicle and fresh settings; `plugins-memory.spec.ts`, five minutes, run with `TGCS_LONG=1`; `plugins-tools.spec.ts` (2), Dowding and Make Terrain DAT
- **SITL**: none now. `plugins.sitl.spec.ts` drove the port of TP's mass plugin on two vehicles, and went with it (see "TP's plugins, one by one").

**C# plugins do not run; each has to be rewritten.**

| What | TP source | Proof |
|---|---|---|
| Init, Loaded, Loop at its rate, Exit; Init false | Plugin.cs, MainV2.cs | unit |
| Nothing runs on a fresh install: the one plugin the app comes with (Glide Range) and each in the folder wait to be turned on. TP loads all in its plugins folder unless `DisabledPlugins` names them (PluginLoader.cs 112, 224) | PluginLoader.cs | e2e |
| None sends anything without a press in it: a minute of a flying vehicle's state and messages leaves the bundled plugin silent | | unit |
| The state goes only to plugins that read `host.cs`, as TP's read it when they want it. Sent to every worker five times a second, it grew the window from 170 to 310 MB in 20 minutes | MainV2.cs | unit; e2e: five minutes with a flying made-up vehicle (`plugins-memory.spec.ts`). The window is not flat: MB each minute with every plugin 183, 367, 345, 355, 362, 387; with none 162, 340, 318, 318, 328, 350. After the second minute the plugins add about 10 MB of 42, so most of the growth is the window's own, not theirs. No 20-minute run since the change |
| An error in a plugin leaves the others running | PluginLoader.cs | unit |
| One that hangs is ended, the app goes on | none: TP's loop stops | unit, e2e |
| A command still waiting for its answer is not tried again once its plugin is off or ended. A parameter may be, for up to 3 seconds | none | unit: the signal |
| Manager: list, enable, disable, errors; `DisabledPlugins` | PluginUI.cs | e2e |
| Actions tab entry | Plugin.cs `AddAction` | **not offered, 2026-12-29, by the maintainer's decision**: a plugin's buttons are in its own screen or its tab of FLY. A command sent by a plugin and its answer: e2e, from its tab |
| FLY tab | example plugins | e2e |
| A page in TP's CONFIG (SETUP here) | `AddPluginViewPage` | **not offered, 2026-12-29, by the maintainer's decision**: a plugin keeps its settings and setup in its own screen or its tab of FLY, and adds nothing to SETUP. It was there and tested before that |
| HUD drawing, EKF and VIBE slots | HUD.cs `OnCustomPaint`, `CustomEkfRenderer` | e2e: the drawn color is on the HUD; VIBE slot seen in a picture. EKF slot and pressing one: not proven |
| Map markers | `GMapOverlay` | e2e. Layers: not proven |
| Map and HUD menus | `FDMenuMap`, `FDMenuHud` | e2e: HUD; SITL: the map menu |
| Permissions | none in TP | unit, e2e |
| State after the window is reloaded | | not proven |

## Ours, beyond TP

| What | Proof |
|---|---|
| A screen in the list of screens, with an icon: controls, or the plugin's HTML and CSS in a frame apart from the app, in the theme's tokens; presses come to the worker; gone with the plugin | unit; e2e: Glide Range's page in the built app under its content policy, the accent token the same in the frame as in the app, a press, a question, the vehicle's answer back in the page. A theme changed while it is open: not proven |
| A tab of FLY with the plugin's own HTML page, as a screen has; told `show` as the page comes into sight | unit: `plugins.test.ts` (a tab takes a page of its own) |
| The maps: `map.set`, objects in the terms of Cursor on Target (a place with a name, a line, an area, a circle), on FLY, PLAN or both; a press on one is told to its plugin; `share` sends them to TAK with the Cursor on Target output and takes them away there; `map.tak` reads what TAK sent. Sharing and reading need the permission `tak`. In place of markers and GeoJSON layers (the maintainer's decision, 2026-12-29: one model for the maps, TAK's) | unit: the call, `on`, `share` and `tak` without the permission, an object as TAK takes it; e2e: Glide Range's objects on both maps, a press |
| HUD items, ticked off under Plugin Items in the HUD's menu | unit; e2e: listed and ticked. The drawing: seen, not tested |
| Dashboard values in Add Tile, a tile like any other | unit (core: listed under the plugin's name, gone with it); e2e: added, and it counts |
| `sitl`: the SITL screen's Start and Stop for a plugin, without leaving the screen it is on | unit: the permission and the calls. A simulator started by a plugin: by hand, 2026-12-29 |
| `map.pois`: the points of interest, read by a plugin | unit: the call |
| `map.elevation`: the ground's height from the app's own data | unit: the call |
| `logs.read`: the log folder by name, rows of the logs it opened | unit: the permission, the calls; services: the listing. A real log read by a plugin: not proven |
| `mission.write`, `plan.set` | unit: the permission. Against a vehicle: not proven |
| The network: any server, by http, https, ws or wss, with nothing named in plugin.json (the maintainer's decision, 2026-12-29: a plugin does online what it needs to). `host.net.fetch` and `connect`, and the worker's own `fetch` and `WebSocket` through them | unit: the request, its size and time, the socket's messages and its end (services), the worker's side (plugins); e2e: a plugin asks a server on this computer by all four ways and gets its answers |
| `api` in plugin.json | unit: read. The refusal of a later one: not proven |
| A message with a severity among the vehicle's (`ui.notify`): the Messages list, the HUD | unit: the call, and what the link host does with it; e2e: the made-up vehicle |
| Glide Range (`bundled/glide.ts`), off at first: the ground in reach with the wind and the end of a glide on this track on both maps, the height to spare over home on the HUD and the dashboard, one warning as home goes out of reach, its settings, the forecast wind, the last flight looked back on | unit: the sums, a flight, the warning, the settings; e2e: the made-up vehicle. In SITL: by hand, the welcome's flight. The forecast and the log check: not proven |

## TP's plugins, one by one

| TP | Here | Proof |
|---|---|---|
| example-watchbutton, example2-menu, example5-latencytracker, example14-mass, example15-leds, example20-multiplepositions, generator, Shortcuts | **taken out, 2026-12-29, by the maintainer's decision**: the app comes with Glide Range alone, and every other plugin is a folder someone added. They were ported and tested before that (the history has them). TP's own build no longer ships upstream's examples either (`164bd9793`); generator and Shortcuts it does ship, and those are not here | none |
| example9-hudonoff | not a plugin any more: TP's own HUD Items now (`FlightData.cs` AddHudItemsMenu), and so the HUD's here (`fly/hud/items.ts`), with its setting `HudItems` and that setting's names | `packages/ui/test/hud-items.test.ts`; e2e plugins.spec "HUD Items hides a part of the HUD" |
| MissionPlanner.Stats | not ported. Its item in the map menu's Misc asks for a folder and does nothing with it, and its counters go to `stats.xml`, which nothing shows. Ours has no Stats in Misc | none |
| ExtGuided (External Guided, in Misc) | not ported | none |
| TerrainMakerPlugin | built in where TP puts it, the PLAN map menu: Map Tool > Make Terrain DAT. The marked area (Alt and drag) or, asked as TP, the screen's; spacing 5 to 100 m, 30 at first; one file per degree, `N47E008.DAT` and the like, in the data folder's `TerrainData`; heights from the app's elevation, a missing one 0 as TP; cancel deletes the unfinished file. `packages/core/src/mission/terrain-dat.ts`, `packages/services/src/terrain/dat.ts`, `packages/ui/src/plan/tools/terrain-dat.plan.tsx` | unit: the bytes equal those of TP's own `TerrainDataFile.cs` and `Location.cs`, compiled with .NET 8 (one cast added where .NET 8 finds `GetBytes(sbyte)` ambiguous; .NET Framework takes the `short` overload, so the latitude's sign byte is the trailer's first) and fed the same made-up heights (holes and half meters in them), for three degrees: S36E149 and S01W001 at 100 m, N47E008 at 50 m (1598, 1974 and 5208 blocks; SHA-256 in `core/test/mission/terrain-dat.test.ts`); the file written and a cancel (`services/test/terrain-dat.test.ts`); e2e: menu, questions, progress, cancel. A whole file from real SRTM heights: not checked against TP |
| Dowding | built in. TP's own build does not have the plugin; where it is installed its two items are in the FLY map menu, and here they are while Dowding is enabled: Dowding (its window, which Search and TOOLS open too) and Dowding Point At. Log in or token, Enable starts it when the app starts, contacts of the last 120 s and then the service's WebSocket, reconnecting after 60 s; blue dots within 100 km of the map's middle, heard in the last 120 s; a click follows one (TP's tooltip), another lets it go. An antenna tracker over serial, TCP or UDP is sent GLOBAL_POSITION_INT for the one followed, a vehicle every 2 s, or Point At; Set as home writes the tracker's item 0 on a press and shows its answer. Cursor on Target in as contacts. `packages/core/src/outputs/dowding.ts`, `packages/outputs/src/dowding.ts`, `packages/ui/src/fly/dowding` | unit (`outputs/test/dowding.test.ts`, 5): a local HTTP and WebSocket server as TP's `Plugins/Dowding/server/node.js`, no account: login, a wrong password, `/contact?thin=true&min_ts=`, the WebSocket's first message, ticks, reconnect, token only; a MAVLink tracker on TCP: nothing until a target, the position once per place, home only on a press; CoT split anywhere. e2e with the made-up link: window, wrong login, markers, tracking tooltip, Point At. Not tried: the real Dowding service, a real tracker |
| FaceMap | PLAN, Survey | see `grid.md` |
| InitialParamsCalculator | SETUP, Initial Tune Params | see `setup-mandatory.md` |
| example6-mapicondesc | map settings | see `fly-map.md` |
| example8-modechange, example21-persistentsimple | mode menu and pinned modes | see `fly-actions.md` |
| example12-forwarding | MAVLink mirror | see `tools.md` |
| AnonymizeBinlog, OpenDroneID2 | not plugins here: `core/src/logs/anonymize.ts` and the Remote ID window, other parts of the app | not checked here against TP's plugins |
| example2.cs to example8.cs | empty files in TP | |

## Not ported

- **Dowding's ONVIF camera** (`ExtLibs/Onvif`): SOAP PTZ control of a camera as a tracker. Nothing else in the app speaks ONVIF; the MAVLink tracker and Cursor on Target are ported.
- **Dowding's password** is not kept, where TP keeps it encrypted: the app has no store for secrets yet. Verify keeps the token the service gives, which Start and the start at launch use.
- **Dowding: a vehicle as the target** is picked in the window's Follow list, where TP takes a click on its map marker: a click there chooses the vehicle in this app.
- **example4-herelink, example13-herelink2**: need the video part.
- **example7-canrtcm, example10-canlogfile, example23-switch, example19-multiforward**: need CAN, files or sockets, which a plugin here does not have.
- **example18-externalapi**: a DTLS server. **example11-trace**: .NET's profiler.
- **example3-fencedist, example16-donate, example17-menuremove, example22-fontsize, example22-payloadconfig, example.cs**: samples that change TP's own forms, or do nothing as shipped.

## Bugs in TP fixed here

| TP | Here |
|---|---|
| MainV2.cs 2975 to 3015: all plugins share one loop thread, so one that hangs stops them all | each has its own thread and is ended when it hangs |
| Enabling or disabling needs a restart | at once |
| Plugins/Dowding/DowdingUI.cs 296: `relative_alt` is the altitude in mm less the tracker's in m | both in mm |
| ExtLibs/WebAPIs/Dowding/Dowding.cs 76, 88: contacts kept by serial, ticks by id, so a drone with a serial is shown twice | both by serial, or id where there is none |
| Dowding.cs 146, 159: the first message is hooked up after the socket has opened, so the service is not told what to send until a reconnect | sent when it opens |
| DowdingUI.cs 494: with neither the start nor the end of a message in a read, the whole 4 KB buffer is added, old bytes included; 431: the CoT serial port is taken from the tracker's list; 462: an accepted CoT client hands the next to the tracker's | the bytes read; its own port; its own |

