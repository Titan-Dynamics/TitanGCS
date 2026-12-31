# Planner settings, layouts, speech, Search, SITL and Help

Rows P-CFG-09, P-SHELL-07, P-SHELL-17 (the list), P-SHELL-20, P-SIM-01 to 04 (the interface), P-SYS-04. TP files: `GCSViews/ConfigurationView/ConfigPlanner.cs`, `ConfigPlannerAdv.cs`, `ExtLibs/Utilities/Settings.cs`, `ExtLibs/Utilities/DisplayView.cs`, `Utilities/Speech.cs`, `ExtLibs/Utilities/Vario.cs`, `GCSViews/SITL.cs`, `GCSViews/Help.cs`, `MainV2.cs`.

Tests: **P** `apps/desktop/tests/planner.spec.ts`, **S** `apps/desktop/tests/sitl-screen.sitl.spec.ts`, **F** `apps/desktop/tests/search-help.spec.ts` (Playwright, the built app); **H** `apps/desktop/test/planner-sitl.sitl.test.ts` (ArduPilot); the rest are unit tests.

## CONFIG, TitanPlanner

| Behavior in TP | Where | Test |
|---|---|---|
| Units of distance, speed, altitude (`distunits`, `speedunits`, `altunits`) | `planner/Planner.tsx`, `stores/units.ts` | P: kept, and used by the altitude question |
| Telemetry rates, their lists and defaults (`CMB_rate*`); -1 leaves the vehicle's own, 0 is off | `Planner.tsx`, `stores/host-config.ts` | P: presets and one rate; that the vehicle sends at them: not proven here |
| Theme, HUD shape | `Planner.tsx` | P: theme; the others not proven |
| GCS ID, auto param commit (only with the layout's flag), reset on USB connect | `Planner.tsx`, `host-config.ts`, `connect.ts` | not proven from the page |
| `Params_BG`, `param_background_others`, `loadwpsonconnect` (on until turned off), rally points and fence after a connect (MainV2.cs doConnect, VehicleParamLoader.cs) | `stores/after-connect.ts` | `after-connect.test.ts` |
| 2D map settings, track length; joystick once its window exists | `Planner.tsx`, `fly/map/MapSettings.tsx` | not proven from here |
| No RC receiver, flight summary on disarm | `Planner.tsx` | `planner-restart.spec.ts` |
| Severity, vario | `planner/SpeechCard.tsx`, `speech/vario.ts` | `planner-page.test.ts`: the vario's tones |
| Double-click and waypoint click | `Planner.tsx` | not proven |
| Password for SETUP and CONFIG, TP's hash (`password_protect`, `password`) | `shell/password.tsx`, `shell/navigation.ts` | P: canceled, wrong, right |
| Profiles: save, replace, load, names, reset. The first of General, which is the first card, by the maintainer | `planner/profiles.ts`, `main/settings.ts` | P: save; `planner-page.test.ts`: names; `apps/desktop/test/settings.test.ts`: files, loading, reset |
| Every setting in a table (ConfigPlannerAdv.cs) | `planner/AllSettings.tsx` | P |
| Keyboard shortcuts | `shell/shortcut-list.ts` | `planner-page.test.ts`: the same as in the code |
| App logs capped at 100 MB of each kind (MainV2.cs) | `main/logging.ts` | `apps/desktop/test/logging.test.ts` |

New: ask before changing mode (`ask_mode_change`), an editor for the Custom layout, the voice (`speech_voice`).

## Speech

| Behavior in TP | Where | Test |
|---|---|---|
| Call-outs for waypoint, mode, battery, altitude, arming, low speed, time, traffic; only when armed; status texts by severity; texts with their values | `core/src/host/speech.ts` | `core/test/host/speech.test.ts` (22) |
| The questions a tick asks; canceled, nothing changes | `planner/SpeechCard.tsx` | P |
| One text after another; of the same call-out the newest | `speech/speaker.ts` | `planner-page.test.ts`; heard by a person: not proven on any system |

## Search everything (new)

Pages, FLY tabs, parameters by name and description, modes, arming, windows, tools, settings, links and shortcuts: `search/`. `search.test.ts` for what is found and its order; F for opening things by the keyboard and for writing a parameter, only by Enter or the button. Setting a mode and arming from it use the same commands as the toolbar; not pressed in a test.

## SITL

| Behavior in TP | Where | Test |
|---|---|---|
| Tiles start a vehicle, connect, and go to FLY | `sitl/index.tsx`, `sitl/run.ts` | S: Plane; H: Plane with its parameters. Copter, Rover, Helicopter, QuadPlane and Sub were not started from the screen; `services/test/sitl.sitl.test.ts` starts them |
| Model, speed, wipe, extra command line, version | `sitl/index.tsx` | passed on; not proven from the screen |
| Home by a click, saved locations, headings. By the maintainer the heading is a line from home, turned by the arrow at its end, where TP asks for it after the name | `sitl/locations.ts`, `HeadingDial.tsx` | `sitl-screen.test.ts`; S. Find (needs the network): not proven |
| Swarm on one link, or a link each | `sitl/run.ts` | H: two copters on one link; the screen's Count and Spacing in S; a link each: services' tests only |
| Download with progress and Cancel | `sitl/run.ts` | services' tests; the screen's Cancel: not proven |
| Stop; stopped too when the vehicle's links are closed | `sitl/run.ts` | S; the second not proven |
| (not in TP) Camera: on or off, mode, FPS, port, analog noise, rain, its URL; for each vehicle that runs, too. With one vehicle it is on the HUD after the start, and the Video tab's own stream is back after Stop | `sitl/CameraCard.tsx`, `sitl/camera/`, `sitl/hud-video.ts` | `sitl-camera/camera.test.ts` (map, track, noise); S "a tile starts its vehicle ...". By hand on Windows: its picture beside `sitl_video.py`'s from the same four places; two copters of a swarm with a camera each |
| Logging, wind and turbulence, swarm spacing, the output of one vehicle (`GCSViews/SITL.Layout.cs`, TP `43e057b72`) | `sitl/index.tsx`, `services/src/sitl/sitl.ts`, `sitl/output.ts` | `sitl.test.ts`, `sitl-screen.test.ts` (files and arguments); the wind in flight: not proven |

## Help

The guides, in a window of TOOLS. The version, updates and shortcuts are in SETTINGS, and the Console is a tool of its own. Search opens them, and the licenses of every package (`tools/licenses/generate.ts`).

## Not ported

| What | Why | Instead |
|---|---|---|
| Theme editor, TP's themes by name | no row asks for it | Dark, Light, the system's; HUD colors in the HUD's menu |
| Layouts Basic, Advanced and Custom, a `custom.displayview` beside the app (`DisplayView.cs`) | the maintainer's choice, 2026-12-27 | Every page and tab is there, as TP's Advanced has them; SITL and the Scripts tab not in a browser. What only a layout of one's own could show is gone with it: the Commit Params button (Ctrl+Y stays), the tick for saving after a write, and the lock on the dashboard |
| Aircraft icon: a picture of one's own for the vehicles (`custom_aircraft_icon`) | the maintainer's choice, 2026-12-27 | A vehicle is a model in the map, or the STL or GLB file that Map Settings names where there is one |
| Log folder (`logdirectory`) | the maintainer's choice, 2026-12-30 | Logs are in `Documents/TitanGCS/logs` |
| `SlowMachine` | it only stops the parameter table from filling by itself on a slow computer | the table draws only what is in sight |
| `CHK_GDIPlus`, `autoHideMenuForce` | WinForms drawing, and a menu that hides | none needed |
| crash reports | none are sent; `analyticsoptout` is there, for the statistics (0019) | none needed |
| Language | the translations are not wired yet | to be added to Appearance |
| `video_device`, `video_options`, `CHK_hudshow` | belong to the Video tab | that tab |
| `showconsole` | there is no console window to hide | the Console window |

## Bugs in TP fixed here

- `Utilities/Speech.cs`: the replacement for a baud rate never matched.
- `MAVLinkInterface.cs` near 5680 and `MainV2.cs` messageHigh: a status text was spoken twice.
- Arming was called out when another vehicle was selected or first seen, and disarming was not called out with "only when armed".
- The battery call-out was repeated on every loop, and the altitude warning kept its maximum from one vehicle to the next.
- Texts were lost while another was being spoken.
- `Settings.cs`: loading a profile left the settings whose name begins with `____`; two profiles could differ only in case.
- `ConfigPlanner.cs` 477 to 950: canceling a speech question left the tick on. 909: canceling the password left the protection on, with whatever password there was.
