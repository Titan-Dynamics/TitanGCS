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

- FLY and PLAN are not put away while another screen is open (`shell/Shell.tsx`): their maps, FLY's video and what their panes hold go on as they were, and nothing starts over when one is back. They are out of sight meanwhile and take no key. PLAN's map takes the place of FLY's as it is opened, and FLY's that of PLAN's while no vehicle is connected: with one, FLY's goes with the vehicle. By the maintainer. Unit `map.test.ts` "a map that stayed ...".
- Without a graphics card and with four cores or fewer, as on a virtual computer, a map is drawn four times a second at most (`drawInSight` in `sight.ts`): each picture took every core, and the rest of the app waited. `map-sight.test.ts`.
- While the map goes with the vehicle, the wheel and two fingers zoom about the middle, where the vehicle is; once it was moved, about the pointer as in TP. `fly-screen.spec.ts` "zooming keeps the vehicle in the middle while the map goes with it".
- The map goes with the vehicle until it is moved away from it, where TP has a Follow button that any drag turns off: moved so that the vehicle stays within a circle about the map's middle, a fifth of its shorter side in radius, it comes back at once when it is let go; moved further it stays, until it is moved back to within that circle and let go, or Re-center is pressed. A zoom changes none of that. Re-center, where Follow was, brings it back from above, north up, at zoom 15; in 3D it stays in 3D, and the first press only brings it back. It goes straight there in a second. The button is dark while the map is moved away, has its mark in the accent while the map goes with the vehicle, and is lit all over while it does so at zoom 15. In Chase a finger on a touchscreen goes round the vehicle as the mouse does, and two fingers come closer.
- Another vehicle that is selected, on the map or elsewhere, is flown to in the view the map has, over the ground and in again, also from a map that was moved away; into FPV by way of the place behind it. With Click on vehicle to select on, the pointer over another vehicle is a hand and the ground's mark is gone, and a double click there only selects it: `double.spec.ts`. Chase and FPV are in the views while a vehicle is connected that knows where it is: at 0, 0 or about there it has no fix yet. `camera.spec.ts`.
- The wind's dial has the sign for wind in it, at its bottom, by the maintainer. It is at the bottom left, with the scale over the position beside it; the position's pill has the coordinate system first, and its height without "above home".
- The ADSB radar, which TP has not, stands at the map's right edge: beside the zoom's bar, and at the edge itself behind the vehicle and in it, where there is no bar. It is dragged to the map's top or its foot, and stays there (`ADSB_RadarTop`). By the maintainer. `radar.spec.ts`.
- ADSB turned off forgets at once what this computer's feeds brought, where TP keeps the aircraft until they are old, and the map fades them out over 0.4 s; what the vehicle itself hears stays, as in TP. `packages/outputs/test/traffic.test.ts` "reads a receiver over TCP".
- The HUD over the view from the vehicle is between the map's controls at the top and at the bottom, by as much at both ends so that its middle stays the middle of the view.
- Every part of the controls' line is as high, as round and of the same glass as the map's buttons are in the theme.
- The mission's strip is in the top bar, by the maintainer, on every screen and as wide as the room left there; on a phone it is under the top bar. The top bar's menu, by its right button, turns it off, and the configured flight modes there. `shell.spec.ts` "its right button…".
- The map's controls, by the maintainer: one line at the left with Re-center, or PLAN's compass while no vehicle that knows where it is is connected, the views, a tick for ADSB (TP's `enableadsb`, which Map Settings has too, with its server), the HUD's tick in the view from the vehicle, and Map Settings, a gear, after all of them.
- Map settings apply as they are changed; TP applies them as the window closes.
- The legend's boxes turn off the line beside them. The distance-to-home balloon has its unit and waits for a home.
- The takeoff altitude is in meters, as in TP, and the box says so. Fly To Coords checks its coordinates. The EKF origin can be set over the sea (TP refuses where it has no ground height).
- Points of interest are kept in the setting `poi.txt`, in the format of TP's file. Import and Export use that format.
- TP's picture of one's own for the vehicles (Choose Image, `custom_aircraft_icon`, `GMapMarkerCustom`) is not here, by the maintainer: a vehicle is a model in the map, in the theme's two colors or two that are picked, or the STL or GLB file that Map Settings names where there is one; a GLB keeps its own colors.
- ADSB's aircraft, by the maintainer: a low-poly model for each aircraft type it knows (193 ICAO types) and else for each category, 29 in all (`map/airspace/models/*.glb`, chosen in `trafficModels.ts`, read by `glb.ts`), in a color that says how far it is from the vehicle (with none connected, orange), with the map's dark edge round it, see-through discs where a propeller or a rotor turns, banked into its turns. In Chase and FPV, and nowhere else, each is a mark, a circle or by the theme four corners: the model fades into it once the camera is there. With Always show 3D models in Map Settings (`adsb_always_models`) it stays a model, with no mark. The radar draws their outlines (`aircraft.ts`, `radarShapes.ts`).
- With several vehicles each has its number under it. TP writes it on copters only.

## The right-click menu (P-DEV-08)

As `GCSViews/FlightData.cs` ArrangeMapMenu leaves TP's at `b96e9ae08`, item for item and in its words (`fly/map/FlyMap.tsx` mapMenu):

| | TP | Ours |
|---|---|---|
| 1 | Go here, Set altitude, Go to coords | Go here, which asks for the altitude every time, and Go to coords. A double click asks a vehicle's the first time, and goes at the last target's altitude after that. `safety.spec.ts`, `double.spec.ts` |
| 2 | POI: Insert here, Import, Export, Clear all (`Controls/PoiMenu.cs`), the last two only with POIs; a POI's own menu: Go here, Edit, Delete | the same, with Insert here as Add here, and Add by coords. A POI's position is typed or pasted as GEO, UTM or MGRS (`map/CoordFields.tsx`), the map's until another is chosen (`POI_CoordinateSystem`). `fly-map.test.ts`, `plan-menu.spec.ts` |
| 3 | Camera/gimbal: Point here, Point at coords, Trigger now, Show photo overlap, then Video full sized, Video mini, Video pop out | the same |
| 4 | Home: Set EKF origin here, Set home here | the same |
| 5 | Misc: Jump to tag, and the Stats and External Guided plugins' items (TP's own build has Stats) | Jump to tag. Neither plugin is ported, so there is no Stats: its item asks for a folder and does nothing with it (`docs/parity/plugins.md`). Three of ours, only where they are of use: SITL here while no vehicle is connected, which opens SITL with home at that place (`sitl/home.ts`, `simulation.spec.ts`), Takeoff with a copter, and Stacked orbit here while several vehicles are connected |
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

## Clouds of the weather overlay

Not in Titan Planner. The clouds are those a geostationary satellite sees (`packages/ui/src/map/satellite.ts`): Himawari,
GOES-West or GOES-East, from NASA GIBS, a frame every 10 minutes, some 40 to 60 minutes old, 2.4 km a pixel. There cloud is what
the infrared shows colder than the air at the ground (Open-Meteo's temperature), or by day what is bright and no warmer
than it, or by night what GeoColor paints blue over America. By night over Asia and Australia low cloud and fog hardly
show, and snow in daylight can pass for low cloud. Over Europe, Africa and western Asia it is the cloud mask of Meteosat,
from EUMETSAT, every 15 minutes. For the whole world all of them are put together, each
where it sees best. Near the poles, and without an answer from them, they are the forecast's cloud cover. The picture itself
is never shown: it says where there is cloud and how much, and the clouds are drawn from that, their shapes made up.

They are one map that lies still over the world until there is a newer picture (`cloud-map.ts`), drawn as the soft clouds of the
3D sky are, from TP's cloud texture. The satellite says how much cloud a place has, read coarsely, and not where each edge is.
The pattern has fixed sizes and is laid from the corner of the world: clouds of 18 and 28 km of texture, turned against each other
so that no repeat shows. Zooming, panning and tilting show the same clouds, from over and from under them. Those that become a few
pixels large as the map zooms out go over into larger ones in the same fields, and over the world there is only what the satellite
saw. In the sky there is also a veil high up, where the satellites see cold cloud that is dark in daylight.

Rain is what radars measured (`radar.ts`, `rain-map.ts`, docs/adr/0020-rain-radar.md), in steps of color from 0.2 to 360 mm/h, on
the ground and on the clouds over it; from under them those clouds are dark. The rain at the middle of the map and the time of the
frame are written beside it. Where no radar covers a place the forecast's rain stands in. Without either it looks as dry weather
does, by the maintainer: nothing says that the radar is missing. A frame may be 45 minutes old and is made of radars of different times: it is no
warning of what is about to come.

The clouds are drawn in a picture of half the screen's size each way and laid over the map (`COARSE` in `clouds.ts`): they are soft, and it is a
quarter of the work. So are their shadows and the rain's colors on the ground (`weather-layer.ts`), by heights read at places that stand still over the
world (`relief.ts`): drawn into the ground they went through the hills and jumped at each reading. The satellites' and radars' pictures are read in a
worker (`weather.worker.ts`), or the map stands still for some frames each time.

The wind is NOAA's forecast (`docs/adr/0021-wind-from-gfs.md`), drawn as long, soft lines that glide along it, gray in light wind and green, yellow and red as it gets stronger, by the maintainer: in 3D, in a layer over the ground at the wind's
height, and in Chase and FPV in the air around the vehicle, where there are fewer; how many are on the screen is the same at any tilt (`ONE_ON` and `ONE_AROUND` in `wind-layer.ts`), and below zoom 12 they are many and short, by the maintainer. On Auto it is the one of its heights nearest to what the scale bar says, by the
maintainer: 100 m at a bar of 100 or 200 m (and closer in with the vehicle over 50 m, else 10 m), 800 m at 1 km, 1500 m at 2 km, 5500 m at 5 km, 9000 m at 10 km, 12000 m further out; in Chase and FPV, which have no
scale bar, by the vehicle's own height. Wind Height in Map Settings fixes one. While it is
shown the wind's dial has it, at the middle of the map, with its height, and not the vehicle's own wind, by the maintainer: the only text of the weather on the map. A press on
the dial shows the next of a dashboard's units.

The rain's colors, a radar's or the forecast's, are on the clouds and not on the ground too. Only a map seen straight from above has them on the
ground, as it goes down through the clouds, and any map does while Clouds is not Realtime. They are gone once the map is tilted by more than
20 to 30 degrees (`rainColors`): the falling rain and the dark clouds are left. From right above nothing is seen of
its fall, and the map is not drawn again for it.

The pattern of the clouds has no repeats: each of its tiles is another part of the texture (`tiled` in `weather-shaders.ts`). They are one flat
deck over the sea, by the maintainer, in every view and in a simulated vehicle's camera alike: mountains stand out of it, and from under it go
up into it (`past` in `weather-shaders.ts`, by the depth MapLibre has of the ground). From further out than zoom 13 they lie over the
mountains too, as the satellites see them (`hillsAt` in `clouds.ts`): a flat deck was left in the valleys alone there, as rivers. They rose with
the hills before, and were over a vehicle on the map that was over them in its camera. Small scattered clouds are found by how much brighter
they are than the darkest ground around (`scattered` in `satellite.ts`).

Lightning (`lightning.ts`) flashes in clouds with tops as cold as a thunderstorm's, some -60 °C, and where a radar measures 50 dBZ or more. **The single flashes are made
up**: no service of measured strikes is asked, and a storm without them is no safer. There are never more than three lights
in a second, and none where the system asks for reduced motion.

They lie at the height of the cloud ceiling of NOAA's GFS model, above the sea (`ceiling.ts`), from the files the wind is from: no
key and no daily limit. Over ground that is higher than the model's own they are as high over that. Where the model has no ceiling it
is Open-Meteo's low, middle or high cloud (`cloudBaseOf` in `weather.ts`), and else 500 m over the ground. The height is taken at the
vehicle, or at the middle of a map that has none within 250 km (`placeOf`), and kept until that is 20 km away (`HeldHeight`): by the middle
alone all the clouds rose as the map was moved from the vehicle to a mountain, and by the cell it was in they went up and down over a
vehicle that circled at the edge of two. Tilted, from Chase and from FPV they have the light of a simulated vehicle's camera
(`cloudLight` in `weather-shaders.ts`), by the maintainer, and from under them come down to the horizon with the Earth's round. In 2D that is by the view's height over the ground, also over a vehicle that is above the clouds. Zooming in goes down through them, in 2D and 3D: they thin out as the view comes to
their height, and under them the ground is clear and they are in the sky. In 2D, where the camera is all but without
perspective, the height is that of a usual camera with the same picture (`viewHeight` in `camera.ts`).

The pictures are fetched for areas and not for views (`WeatherOverlay.tsx`): first 1900 km around the middle of the map, then
the same around the vehicle once it has a position, and behind that 7500 km around and the world. They are kept for 10 minutes
(`weather-source.ts`), and both maps share them. Where none is there yet no cloud is drawn. Open-Meteo
counts each place and refuses after 10 000 a day: a forecast is asked for once an hour, kept over a new start, and shown for up to about 3 hours when
there is no newer one, and after a refusal nothing is asked for an hour (`weather-source.test.ts`). Open-Meteo has a limit by the hour and
the day and counts every place asked for: without it the satellites' clouds are still shown. Proof:
`packages/ui/test/satellite.test.ts`, `packages/ui/test/lightning.test.ts`, `packages/ui/test/weather.test.ts`, `packages/ui/test/rain-radar.test.ts`, `packages/ui/test/relief.test.ts`,
`apps/desktop/tests/weather.spec.ts`.
