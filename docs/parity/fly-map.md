# FLY screen: layout, HUD pane and 2D map

Sources read: `GCSViews/FlightData.cs`, `Controls/{DataMapOverlay,Map2DSettingsDialog,Map2DSettings,MapZoom,PoiMenu,PoiDialog}.cs`, `ExtLibs/Maps/{GMapMarkerBase,GMapMarkerPlane,GMapMarkerQuad,GMapMarkerCustom,WPOverlay2}.cs`, `Utilities/{POI,TabArrangement,Mission/*}.cs`, `Common.cs`, `ExtLibs/Controls/HUD.cs`.

## Proof

| What | Test |
|---|---|
| Arm, Takeoff, Fly To Here at an altitude, RTL, land, disarm, all by the interface | `apps/desktop/tests/flight.sitl.spec.ts` (real app, ArduCopter SITL) |
| Two vehicles on two links: commands go to the chosen one, losing one leaves the other | `apps/desktop/tests/vehicles.sitl.spec.ts` |
| Tab strip order, hiding, adding | `packages/ui/test/tab-arrangement.test.ts` (TP's TabArrangementTests) |
| Coordinates, coordinate boxes, the gliding follow, on a turned map too | `packages/ui/test/fly-map.test.ts` |
| HUD values | `packages/ui/test/hud-data.test.ts` |
| POI file: names, colors, no duplicates | `packages/core/test/poi/poi.test.ts` |

## Differences from TP

- FLY and PLAN are not put away while another screen is open (`shell/Shell.tsx`): their maps, FLY's video and what their panes hold go on as they were, and nothing starts over when one is back. They are out of sight meanwhile and take no key. PLAN's map takes the place of FLY's as it is opened, as in TP (`FlightPlanner.cs` Activate), and FLY's that of PLAN's, only while no vehicle is connected; with one, each keeps its own place. By the maintainer. Unit `map.test.ts` "a map that stayed ...".
- While the map goes with the vehicle, the wheel and two fingers zoom about the middle, where the vehicle is; once it was moved, about the pointer as in TP. `fly-screen.spec.ts` "zooming keeps the vehicle in the middle while the map goes with it".
- The map goes with the vehicle until it is moved away from it, where TP has a Follow button that any drag turns off: moved so that the vehicle stays within a circle about the map's middle, a fifth of its shorter side in radius, it comes back at once when it is let go; moved further it stays, until it is moved back to within that circle and let go, or Re-center is pressed. A zoom changes none of that. Re-center, where Follow was, brings it back from above, north up, at zoom 15. The button is dark while the map is moved away, has its mark in the accent while the map goes with the vehicle, and is lit all over while it does so at zoom 15. In Chase a finger on a touchscreen goes round the vehicle as the mouse does, and two fingers come closer.
- The wind's dial has the sign for wind at its top left, under its rim, by the maintainer. It is at the bottom left, with the scale over the position beside it; the position's pill has the coordinate system first, and its height without "above home".
- The ADSB radar, which TP has not, stands at the map's right edge: beside the zoom's bar, and at the edge itself behind the vehicle and in it, where there is no bar. It is dragged to the map's top or its foot, and stays there (`ADSB_RadarTop`). By the maintainer. `radar.spec.ts`.
- ADSB turned off forgets at once what this computer's feeds brought, where TP keeps the aircraft until they are old, and the map fades them out over 0.4 s; what the vehicle itself hears stays, as in TP. `packages/outputs/test/traffic.test.ts` "reads a receiver over TCP".
- The HUD over the view from the vehicle is between the map's controls at the top and at the bottom, by as much at both ends so that its middle stays the middle of the view.
- Every part of the controls' line is as high, as round and of the same glass as the map's buttons are in the theme.
- The map's controls, by the maintainer: the mission's strip as wide as the map, and under it one line at the left with Re-center, the views, a tick for ADSB (TP's `enableadsb`, which Map Settings has too, with its server), the HUD's tick in the view from the vehicle, and Map Settings, a gear, after all of them.
- Map settings apply as they are changed; TP applies them as the window closes.
- The legend's boxes turn off the line beside them. The distance-to-home balloon has its unit and waits for a home.
- The takeoff altitude is in meters, as in TP, and the box says so. Fly To Coords checks its coordinates. The EKF origin can be set over the sea (TP refuses where it has no ground height).
- Points of interest are kept in the setting `poi.txt`, in the format of TP's file. Import and Export use that format.
- TP's picture of one's own for the vehicles (Choose Image, `custom_aircraft_icon`, `GMapMarkerCustom`) is not here, by the maintainer: a vehicle is a model in the map, in the theme's two colors or two that are picked, or the STL or GLB file that Map Settings names where there is one; a GLB keeps its own colors.
- ADSB's aircraft are not TP's pictures (`GMapMarkerADSBPlane`'s 72 px sprites, colored where they were white), by the maintainer: a low-poly model for each aircraft type it knows (193 ICAO types) and else for each category, 29 in all (`map/airspace/models/*.glb`, chosen in `trafficModels.ts`, read by `glb.ts`), in the color of its light, by how far it is from the vehicle (with none connected, orange), with the map's dark edge round it, see-through discs where a propeller or a rotor turns, banked into its turns. In Chase and FPV, and nowhere else, each is a ball of light: the model fades into it once the camera is there. With Always show 3D models in Map Settings (`adsb_always_models`) it stays a model, with no light. The radar draws their outlines (`aircraft.ts`, `radarShapes.ts`).
- With several vehicles each has its number under it. TP writes it on copters only.

## The right-click menu (P-DEV-08)

As `GCSViews/FlightData.cs` ArrangeMapMenu leaves TP's at `b96e9ae08`, item for item and in its words (`fly/map/FlyMap.tsx` mapMenu):

| | TP | Ours |
|---|---|---|
| 1 | Go here, Set altitude, Go to coords | the same |
| 2 | POI: Add here (TP's Insert here), Import, Export, Clear all (`Controls/PoiMenu.cs`), the last two only with POIs; a POI's own menu: Go here, Edit, Delete | the same |
| 3 | Camera/gimbal: Point here, Point at coords, Trigger now, Show photo overlap, then Video full sized, Video mini, Video pop out | the same |
| 4 | Home: Set EKF origin here, Set home here | the same |
| 5 | Misc: Jump to tag, and the Stats and External Guided plugins' items (TP's own build has Stats) | Jump to tag. Neither plugin is ported, so there is no Stats: its item asks for a folder and does nothing with it (`docs/parity/plugins.md`). Two of ours, only where they are of use: Takeoff with a copter, and Stacked orbit here while several vehicles are connected |
| 6 | what plugins add, after it: none in TP's own build | none on a fresh install: Dowding's two while Dowding is enabled, and those of plugins that were turned on |

TP hides Flight planner and Takeoff; they are not in ours, but for Takeoff with a copter, in Misc. The
double-click hint beside the first item is gone, as TP has none. Proof: `apps/desktop/tests/safety.spec.ts` "on the map of FLY"
and "a copter has Takeoff in Misc", `plan-generators.spec.ts` and `safety.spec.ts` for Stacked orbit here, `fly-screen.spec.ts`
and `plan-menu.spec.ts` for the POIs, `video.spec.ts` for the video, `commands.sitl.spec.ts` for each command. The whole order
was read off the running app once and is not kept by a test.

## Bugs of ours fixed

- The buttons and keys of the zoom's bar did nothing while the map went with a vehicle: following it ended MapLibre's own zoom on its first frame. They zoom frame by frame now (`camera.ts` zoomBy). `fly-screen.spec.ts` "the map: it glides ...".
- Two maps that are both awake keep one place: the one out of sight no longer writes its own over that of the one in sight (`MapView.tsx`).
- On a map too narrow for its line of controls, that lay over the zoom's bar: it goes on in a second line.
- While the map was dragged the vehicle, and the traffic, could be a frame behind the ground. They were drawn in a frame loop of their own, whose turn comes before the map takes the drag. They are drawn again as the map is (`map/VehicleLayer.tsx`, `map/airspace/AdsbLayer.tsx`, on the map's `render`). Not proven by a test: a frame can't be told apart in the test window.
- Missions are drawn in the mock's white where TP's default rules say yellow. A style of the person's own (`missionstyle`) is used as it is. With thousands of waypoints those in view are marked, and not all of them when they would cover each other.
- The speed tape says GS when there is no airspeed. The vertical speed is in ft/min when altitudes are in feet. The flight mode is in the top bar, not on the HUD. New installs start at 16:9.
