# The 3D map

Sources read: `Controls/Map3D/**` (TP), the section "3D Map (Map3D)" of `spec/reference/TP_CHANGES.md`, the mock `Fly3D`.

Ours: `packages/core/src/map3d/` (what can be computed without a screen), `packages/core/src/host/map3d.ts` (which vehicles have a position, their model, the tailsitter's frame), `packages/ui/src/map3d/` (the settings, and the vehicles' models, read in a worker).

Tests: **U** `packages/core/test/map3d/{terrain,scene,overlays}.test.ts` (TP's TailsitterFrameTests and VehiclePositionTests, and some of its Map3DTerrainTests, are among them) and `packages/core/test/host/map3d.test.ts`; **L** looked at in the app. The app's tests of TP's 3D map as a tab of its own went with that tab, when the 2D and 3D maps became one: what is drawn on the one map is looked at, and its behaviour is in `fly-screen.spec.ts`, `double.spec.ts` and `radar.spec.ts`. The old engine this table was proven on was taken out by the maintainer, and MapLibre draws the 3D map (The one map, below): the unit tests of its own went with it, as the rows say.

| Row | What | TP | Proof |
|---|---|---|---|
| P-3D-01 | Quadtree, level of detail, order of loading, no holes or overlaps, skirts, coarse ground fading, antimeridian | `Terrain/` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map |
| P-3D-01 | Grid floor of 10, 100 and 1000 m where there is no ground | `Rendering/` | L (S) went with the old engine, which the maintainer took out: MapLibre draws the 3D map, with no grid floor |
| P-3D-01 | Tiles are fetched, decoded and meshed in workers (up to 14) | `Terrain/` | E went with the old engine, which the maintainer took out: MapLibre draws the 3D map |
| P-3D-02 | The 2D map's tiles and cache; works offline | `Terrain/` | E. A `.mappack` fills the same cache; not tried in 3D |
| P-3D-03 | Heights from the elevation service; a tile waits with its parent's or its known heights and is meshed again | `Terrain/` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map; seen over the Alps while SRTM cells came |
| P-3D-04 | A model for each type; a quadplane by `Q_ENABLE` too | `Map3D.Vehicles.cs` | U; plane and copter L. Quadplane, helicopter, rover, boat and sub not looked at |
| P-3D-04 | Tailsitter attitude, through both transitions | `Scene/TailsitterModel.cs` | U. Not flown in SITL |
| P-3D-04 | Other vehicles, half transparent, with rings | `Map3D.Vehicles.cs` | U (rings) went with the old engine, which the maintainer took out: MapLibre draws the 3D map; L, from afar only |
| P-3D-04 | Own STL or GLB file | `Rendering/STLModelLoader.cs` | U (reading). Choosing one in the dialog: not proven |
| P-3D-05 | Chase, FPV, Alt+F; drag, wheel | `Map3D.Input.cs` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map; E |
| P-3D-05 | The camera's place kept when the map closes | `Map3D.cs` | not proven |
| P-3D-06, P-FIX-10 | Trail, its length, its end at the vehicle | `Overlays/` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map; L |
| P-3D-06, P-FIX-41 | Heading, GPS heading and bearing lines, turn arc | `Overlays/` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map; lines L, arc not looked at |
| P-3D-06 | Waypoints at their frame's height, legs that follow the ground, fading, yellow dots | `Overlays/MissionOverlay.cs` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map; L |
| ours | Waypoints, home and where Guided goes as the 2D map's too, not TP's 3D pictures of them: the same shapes, colors by kind or the theme's, the states of the one flown to and of those done, and only in Auto | Went with the old engine, which the maintainer took out: MapLibre draws the 3D map, the waypoints in `map/MissionLayer.tsx` |
| P-3D-07 | ADS-B, hidden by terrain, facts under the mouse | `Overlays/AdsbOverlay.cs` | U; E with one made-up aircraft. One behind a hill: not looked at |
| P-3D-08 | Three cloud layers, haze, sky | `Rendering/` | U (clouds), L |
| | Not TP's: the ground's pictures in the theme's `map.imagery` tone, as the 2D maps' | | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map; E "in the Recon theme" |
| P-3D-09, P-VID-26 | HUD Overlay, by its tick: Alt+H is the video's alone | `Map3D.cs` | E, L |
| P-3D-09 | Settings under TP's keys, Reset, Camera Dist and Height off in FPV | `Map3DSettingsDialog.cs` | E |
| P-3D-09 | Smooth Movement | `Scene/` | U |
| P-3D-05 | The chase camera stays out of the model (TP `43e057b72`) | `Scene/ChaseClearance.cs` | U (TP's tests) went with the old engine, which the maintainer took out: MapLibre draws the 3D map |
| P-3D-06 | The fence's exclusions as red walls (TP `43e057b72`) | `Overlays/FenceOverlay.cs` | U `overlays.test.ts` of their height, which the walls of `map/MissionLayer.tsx` take; the rest went with the old engine, which the maintainer took out: MapLibre draws the 3D map; L |
| P-3D-06 | POIs and rally points in the 2D map's pictures (the disc in the POI's color, the purple disc with a white R: `GMapMarkerPOI.Draw`, `GMapMarkerRallyPt.Draw`), square to the camera, their names under the mouse (TP `68c53725c`) | `Overlays/PointsOverlay.cs` | E, L; `packages/core/test/poi/poi.test.ts` for the outline's color |
| P-3D-06 | The turn arc for planes only (TP `43e057b72`) | `Common.IsPlane` | U went with the old engine, which the maintainer took out: MapLibre draws the 3D map |
| P-3D-10 | A telemetry log shows in it | `Map3D.Vehicles.cs` | S, with a log of a vehicle on the ground. Speed, pause and rewind: not proven |
| P-3D-11 | Stats For Nerds | `Map3D.cs` | E, on the one map again: `fly/map/Nerds.tsx`, `map/nerds.ts`; `apps/desktop/tests/stats.spec.ts`, `packages/ui/test/frame-stats.test.ts` |
| P-3D-12 | Hidden: nothing is drawn. No vehicle: one picture a second | `Map3D.cs` | E |
| P-3D-12 | Memory freed after a minute hidden | `Map3D.cs` | not proven in the app; U for the terrain's own went with the old engine, which the maintainer took out: MapLibre draws the 3D map |
| P-3D-12 | Goes back to the 2D map's place on disconnect | `Map3D.cs` | S |
| P-3D-12 | Comes back from a lost graphics context | none | E |
| P-3D-13 | Without a vehicle it follows the 2D map; a vehicle counts once it has a position | `Scene/VehiclePosition.cs` | U, E, S |

## The one map

By the maintainer the 2D map and this one are one: `packages/ui/src/map`, MapLibre's, which every screen's map already was. There is one scene, always 3D, with the ground's heights and everything at its own; 2D is its camera straight above, all but without perspective. Nothing has a flat version but what is drawn on the ground. The 3D Map tab and its window are gone.

| What | Where | Proof |
|---|---|---|
| Terrain from the elevation service and a sky, from the start | `map/camera.ts` dress, `map/terrain.ts` (`dem://` tiles, Terrarium) | L in the app under test over made-up hills; real ground seen by the maintainer |
| 2D, 3D, Chase and FPV in FLY (Alt+F for FPV); 2D and 3D in PLAN. From above the camera's angle of view is 2°, MapLibre's own from a tilt of 25° on, so that what is high is over its place on the ground. Once no vehicle is connected Chase and FPV are flown out of into 2D, over where it was (`camera.spec.ts`) | `fly/map/FlyMap.tsx` ViewSwitch, `map/TiltButton.tsx`, `map/camera.ts` fit | L; the zoom is the same after every change of view (measured) |
| The middle button turns the map, with Shift it moves it, with Ctrl it zooms, and a drag with a mouse's right button is the same where that is turned on (Right-click to tilt/rotate in Map Settings); two fingers on a trackpad turn it (Trackpad 3D controls there) | `map/camera.ts` blenderControls, `map/right-button.ts` | L, `fly-screen.spec.ts`, U `packages/ui/test/right-button.test.ts` (the mouse); the trackpad not tried |
| Every change of view is flown: the view goes over from the one into the other in a second, the size things are drawn at evenly, the turn the short way round; between 2D and 3D the map tilts | `map/views.ts` blend, `fly/map/flight.ts`, `map/camera.ts` settle | U `packages/ui/test/fly-map.test.ts`; where each view comes to rest measured in the app under test, the same zoom after every change. How it looks on the way was not seen: the hidden window draws a frame or two a second |
| The map holds the vehicle itself in the middle, at its height, in 2D and 3D; moved a little (the vehicle within a fifth of the map's shorter side of its middle) it comes back at once, and moved further it stays the person's until they move it back to within that or press Re-center | `fly/map/follow.ts` | L: panned 128 px, back within 2 s; panned 346 px, still there 3.5 s on, also after a zoom out and in; panned back to 117 px and let go, with the vehicle again; Re-center and Chase bring it back |
| Re-center, where TP's Follow is: the vehicle in the middle from above, north up, at zoom 15. 3D stays 3D, tilted and turned as it is: one that was moved away comes back as near as it is, and the next press goes to zoom 15 (`fly-screen.spec.ts`). Always flown to, and straight, also from Chase, FPV and far away | `fly/map/Director.tsx` `recenter` | L: from 3D and 4 km away, and from Chase: zoom 15.00, bearing 0, pitch 0, within 15 m of the vehicle, the view 2D |
| The zoom's bar measures by the map's own limits, whatever MapLibre's is while the camera is flown, and shows the zoom of the view that is shown, which a flight ends at; it comes and goes with the view, with no wait | `map/camera.ts` `viewZoom`, `deepest`; `map/MapView.tsx` `ZoomRail` | L: flown back from 4 km away in 3D: of 24 all the way while MapLibre's limit was 33, the knob at 36.0% as it landed and after; from Chase: 24 down to 15 |
| Tiles: 64 asked for at a time (MapLibre's 16, and 8 while the map moves, which one that follows a vehicle always does), 700 kept, and the coarse ones of zoom 10 and less drawn under the map's own | `map/MapView.tsx` | not measured |
| Every vehicle a model at its height in every view, eased as TP's (VehicleTracker, Smooth Movement), never smaller than its 2D picture was; its lines, turn arc and avoidance rings at its height; the others by InactiveDisplayStyle | `map/ModelLayer.tsx`, `map/poses.ts` | L |
| A theme's arrow for the vehicles and the person's own picture of them stay pictures, at the vehicle's height; the numbers of several vehicles too | `map/VehicleLayer.tsx` | not looked at |
| Waypoints, rally points and Guided's target at their height, each on a line to the ground; the legs with their arrowheads, the line to the waypoint flown to and the trail at their heights | `map/MissionLayer.tsx` missionHeights, `map/scene3d.ts`, `map/layers.tsx` MapMarker `alt` | L |
| Fences as walls to FENCE_ALT_MAX over home (100 m without it) over their lines on the ground, inclusions too | `map/MissionLayer.tsx` FenceLayer | L |
| ADS-B aircraft at their height: a model of each kind, the 2D map's; in Chase and FPV a mark in its place, a circle or by the theme four corners (`map/airspace/swap.ts`), colored by how far it is from the vehicle (red to 5 km, yellow at 10, green from 20, gray on the ground); their facts under the mouse there. By the maintainer those on the ground are seen at a fifth, their marks too, and have no dark edge; near them their models turn white and are seen at three quarters | `map/ModelLayer.tsx`, `map/models/aircraft.ts`, `core/map3d/traffic.ts` trafficColor, `map/airspace/AdsbLayer.tsx` | L with two made-up aircraft; the facts not tried |
| The clouds, TP's three layers, while the camera is under them, each coming in over the last 900 m before it; Haze in Map Settings. By the maintainer TP's Cloud Density is no setting: Clouds in Map Settings is Off, Decorative (these, at TP's 50, as it starts) or Realtime (the weather's), for the map and the simulated cameras | `map/clouds.ts`, `map/sky.ts` sky, haze | L |
| (not in TP) Time of day in Map Settings: Off (as it starts), Day, Golden hour, Night, Realtime, or Custom, an hour that is set. Haze starts at 10 % and is the same for each. The tilted map's sky under a high sun as the air scatters its light, a deeper blue the higher one looks and with more contrast and color, as film has it, and under a low one (all of it under 10 degrees, none over 22) and by night that of the simulated vehicles' cameras, with their lens and the shade of the Decorative clouds on the ground, the clouds in the same light, the ground's pictures lit by how each slope faces that sun and seen through air of the color of the sky behind it, stars by night, and with the sun in view its rays, bloom and the flare of a lens. From straight above, in 2D, the ground and the weather's clouds are in the same light, with no sky, no lens and no slopes. On PLAN and with Off the map is drawn as before; with Off its layers are not on the map. A simulated vehicle's camera has the same sun. The Decorative clouds are then the cameras' one layer, on the map and in a camera over the same place, at one height for a flight (2400 m over home, 1000 m over the vehicle at least), and go with TP's wind by the clock; with Off the map has TP's three sheets, and a camera its own clouds in the simulator's wind | `core map3d/sun.ts`, `core map3d/daylight.ts`, `map/daylight.ts`, `map/atmosphere.ts`, `map/sun-glare.ts`, `map/made-clouds.ts`, `sitl/camera/light.ts` | U `sun`, `daylight`, `sun-glare`, `made-clouds`; e2e `weather.spec.ts`; L over real ground and in the camera of a simulated plane |
| The way the vehicle came (Flight Path in Map Settings): where it was drawn, which has no corners however its fixes are, and before the map was in sight a curve through those | `fly/map/FlyMap.tsx` Track, `map/track-math.ts` wayCame, `core/map3d/tracker.ts` Way | U `packages/ui/test/track.test.ts`, `packages/ui/test/map.test.ts`; three recorded flights replayed |
| Chase by two fingers and a pinch on a trackpad, and by the middle button; the camera goes round the vehicle at its distance | `fly/map/chase.ts` chaseControls | not tried on a trackpad |
| Chase and FPV draw from a few centimeters to 300 km, and the view from above from well before the ground: MapLibre's own start would cut off the model and the ground under it | `map/camera.ts` depthRange, fit (MapLibre's camera state, no public call) | L |
| One Map Settings window, the 3D map's under 3D; without Rotate the map, Show the distance to home, Camera Dist and Camera Height | `fly/map/MapSettings.tsx` | L |
| Chase starts 3.4 lengths of the model behind it and a third of one above, every time; the wheel goes a tenth nearer or further with each notch | `fly/map/chase.ts` | not looked at since |
| PLAN's compass: its needle points north, a press turns the map north up. FLY has Re-center for that, and the compass while no vehicle knows where it is | `map/NorthButton.tsx` | L: turned 60°, back to 0 after a press |

Not as the 2D map had them: a leg's dashes (jumps and takeoff legs are solid), the casing under the legs, the part of the leg behind the vehicle in another color, ADS-B pictures as flat pictures (each is a solid now). Not on the one map yet: the HUD over the map, legs that follow the ground for terrain altitudes, loiter circles at their height, what plugins, KML, photos and the gimbal draw (on the ground as before). The old engine was taken out by the maintainer, and MapLibre draws the 3D map: what is left in `packages/ui/src/map3d` is its settings (`settings.ts`), the vehicles' models (`sources.ts`, read in `model.worker.ts`), the vehicles the link host knows (`vehicles.ts`) and the clouds' shader (`gl/shaders.ts`). The app tests that count on the flat map's lines and settings names are stale.

## Speed

Apple M4, macOS, a hidden window of 1440 by 900, Google satellite over Zermatt, three vehicles, Stats For Nerds open: 144 frames a second on average (the screen's rate), 113 to 118 in the slowest, 0.5 to 1.0 ms of the interface's time for each, while 30 to 50 tiles a second loaded: measured on the 3D map that was a tab of its own.

The folder keeps the tiles and heights. Not measured: Windows, Linux, weaker graphics, long flights.

## Differences from TP

- The cameras are Chase and FPV, as in Titan Planner. The orbiting one of the mock was taken out, by the maintainer: dragging goes round the vehicle in Chase.
- The picture is that of the map chosen for 2D. TP's is always Google's satellite.
- A log's or a vehicle's clock is not used: a position is as old as the moment it came.
- The mock's small 2D map in the corner is not made: FLY has the 2D map beside it.
- The registry entry that asks Windows for the faster graphics card is not made. The map asks the browser engine for it (`powerPreference`); whether Windows follows was not tried.

## Quality

Map Settings, System, by the maintainer (`packages/ui/src/map/quality.ts`): Full and Limited, which is for slow computers: a flat
map, from above alone and north up, with pictures as fine as Full's.

- It has no ground with heights, and all that is on it lies on it. The vehicle is a picture of its model from right above, made
  once and turned to its heading (`map/VehicleSprites.tsx`), and the aircraft around are flat pictures in place of models
  (`map/airspace/sheet.ts`, `map/models/flat.ts`). Propagation colors the ground all the same.
- Of the weather it has the rain and the wind, as Full has them from above, and no clouds, and there is no time of day. What was
  chosen of them is there again with Full. The wind's lines are the same, on a sheet of their own over the map
  (`map/wind-sheet.ts`): as a layer in it they had the whole map drawn again thirty times a second.
- A drag with the middle or the right button does nothing there, and two fingers on a trackpad zoom, with Trackpad 3D controls off. Re-center first brings
  the map back at the zoom it has, and then takes it to 15.
- The map, the HUD and the radar are drawn together, 30 times a second at most (`map/pace.ts`), the map only once something on
  it has moved by half a pixel or turned by a quarter of a degree (`map/poses.ts` `looksAs`), and the radar four times a second.
  Measured with the made-up vehicle flying at zoom 15 and aircraft around it (hidden window, 1440 × 900 at 150 %, Intel Arc B390,
  2026-12-31), the graphics card's 3D use of the app alone: 18.6% with Full, 7.4% with Limited and 7.5% with its rain. The wind adds
  one to two percent on its sheet, and more than four as a layer of the map; on a map at rest, which costs nothing, it takes 1.6%.

`apps/desktop/tests/quality.spec.ts`, `apps/desktop/tests/weather.spec.ts`, `packages/ui/test/pace.test.ts`,
`packages/ui/test/terrain-colors.test.ts`, `packages/ui/test/wind-sheet.test.ts`.

## The ground round the camera

TP `Terrain/TerrainQuadtree.cs`, `Map3D.cs` ViewRadius. `packages/ui/src/map/around.ts`, `terrain.ts`.

- Round the camera, in view or not, a tile is refined until one of its pixels takes no more than 5 of the screen's (TP's 1.25
  times its PrefetchFactor of 4), from tiles of zoom 9, out to TP's view radius: 30 to 150 km, by the camera's height. A camera
  60 m up keeps some 520 pictures and 115 tiles of heights, one 2.4 km up 340 and 245. `packages/ui/test/around.test.ts`.
- No ground is drawn at sea level while its heights are on their way. Measured in the app (hidden window, ground of 500 m,
  every 15 ms, 2026-12-26): before, some of the ground in view stood at sea level for 120 ms on tilting, 250 ms on tilting
  further, 1.4 s after a turn of 180 degrees and 100 ms after a jump; after, for none of them, and the ground 8, 20 and 30 km
  behind the camera had its heights before it was turned to.
- The service: a grid says it is on its way only where a height of its own is not known, and a cell that is not on disk is
  looked for once in two seconds, not at each of a tile's 16 384 points (0.6 s a tile before).
- The far ground has its heights too. MapLibre draws it in tiles coarser than zoom 9, which had none: a tile that wide is
  over dozens of SRTM cells. It stood at sea level, the plateau behind Everest five kilometers under its place, and came up
  as the map was turned or tilted and its tiles were finer ones. Those tiles are of the world's own heights now (Mapzen's,
  `services/src/elevation/grid.ts` coarse), whichever source is chosen. Measured in the app (hidden window, 2026-12-31): before,
  the ground's tiles of zoom 3 to 8 in a view over Everest had no heights; after, each has those of the tile a zoom coarser.
  `packages/services/test/elevation.test.ts`.
- The tiles the ground is drawn in are chosen by the camera's height over the ground in Chase and FPV too, as the sources'
  are (`map/camera.ts` holdGround). MapLibre's own rule has the height over the middle of the view, which is none for a level
  look. Measured the same day, FPV 330 m up, nose from 25 degrees down to 15 up: before, another set of tiles at every angle
  within 10 degrees of level, the coarsest at level; after, the same set from 3 down to 10 up, and nearer ones only where
  they leave the picture. `packages/ui/test/camera-depth.test.ts`.
- What is on the disk is there at once. Measured in the app (hidden window, no network, 2026-12-31), from a jump until every
  tile of the new view was there: over Everest 8.2 s before and 0.7 s after, low in the Alps 11.3 s and 1.0 s, the same turned
  round 4.1 s and 0.4 s, and back at a place seen a while ago 2.5 s and none. The heights took it: each tile's 16 384 were asked
  for one by one (30 ms a tile, 0.6 after), and the false peaks of Mapzen's looked for by sorting (up to 150 ms a tile, 5 to 20
  after, with the same result to the last height), all on the thread that hands out the pictures, which waited for the last of
  them. They are unpacked on threads of their own now (`apps/desktop/src/services/heights.ts`), a picture is shown before it is
  on the disk, only tiles that lack heights are asked for again, and the map keeps the 700 tiles it was always told to: MapLibre
  had it at five screens' worth, whatever the number (`map/MapView.tsx` maxTileCacheZoomLevels).
- The sky has the far ground's color under the line it ends at too (`map/fog.ts` skyUnder). MapLibre's draws nothing there:
  from far out and looking north, where the world's map ends at 85 degrees before the sky begins, a dark bar stood between
  the two. `packages/ui/test/fog.test.ts`.

## Bugs in TP fixed here

Those of `Overlays/MissionOverlay.cs` and `Map3D.Input.cs` were fixed in the old engine, which was taken out by the maintainer, and MapLibre draws the 3D map: their tests went with it.

- `Overlays/MissionOverlay.cs:404`: a marker's number was its place in the list, so every number after a command without a position was wrong. It is the item's number.
- `Overlays/MissionOverlay.cs:176, 373`: home's altitude was added to the guided target's whatever its frame. It is drawn at its frame's height.
- `Overlays/MissionOverlay.cs:373-382`: the guided target was drawn twice when the vehicle also reported it. Once.
- `Overlays/MissionOverlay.cs:396`: markers were sorted by distance from the vehicle, so near ones could be behind far ones. By distance from the eye.
- `Overlays/MissionOverlay.cs:131, 147`: only DO_SET_ROI was left out of the route. So are DO_SET_ROI_LOCATION and the older ROI.
- `Overlays/AdsbOverlay.cs:240`: Alt Delta compared the aircraft's height above the sea with the vehicle's above home. Both are above the sea.
- `Map3D.Input.cs:115, 145`: dragging and the wheel snapped the camera back to 5 m high and 10 m away, though the dialog takes 100. They go as far as the dialog.
- `Rendering/STLModelLoader.cs:304`: only text STL files could be read. Binary ones too.

## For others to use

`?home=lat,lng,alt` puts the made-up vehicles elsewhere, and `?traffic=1` adds an aircraft.
