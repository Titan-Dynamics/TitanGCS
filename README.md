<div align="center">

<img width="128" height="128" alt="" src=".github/icon.png">

# TitanGCS

**A modern ground control station for Ardupilot/mavlink vehicles.**<br>
Windows, macOS, Linux, Android and the browser.

[**Download**](https://github.com/Titan-Dynamics/TitanGCS/releases/latest) &nbsp;·&nbsp;
[Development build](https://github.com/Titan-Dynamics/TitanGCS/releases/tag/development-build) &nbsp;·&nbsp;
[Build it yourself](#build-from-source) &nbsp;·&nbsp;
[Report a problem](https://github.com/Titan-Dynamics/TitanGCS/issues)

<img alt="FLY: the HUD, the dashboard and the vehicle followed over 3D terrain" src=".github/screenshots/fly.webp">

</div>

TitanGCS flies, plans, sets up and simulates multirotors, planes, VTOLs, helicopters, rovers and subs over MAVLink. It's based on [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner), the Titan Dynamics edition of Mission Planner,
rebuilt from the ground up in TypeScript, React and Electron. It needs no .NET and no Mono, and it reads Titan Planner's
missions, parameter files and logs.

## What it does

### Fly

- **One map, four views.** 2D, 3D, Chase and FPV are one scene over real terrain, with the mission, fence, rally points,
  traffic and every vehicle in it.
- **A HUD that keeps up.** Titan, Aviator, Recon and Legacy styles, drawn with every frame between the vehicle's reports,
  over live video if you like.
- **Your dashboard.** Tiles with trends, bars, units and warning levels. Tabs dock, move and pop out into windows.
- **Many vehicles.** Several links at once, several vehicles on each, formations and swarms.

### Your layout

<img alt="The layout editor with Full map, Three columns and Cockpit" src=".github/screenshots/layouts.webp">

- Seven to start from: Classic, Switched, Cockpit, Full map, Widgets, Full HUD and Three columns.
- Drag the map, the HUD, the dashboard, any tab or a single value where you want it, docked or floating.
- Keep your own by name, and right-click the layout button to change between them.

### Watch the weather

<img alt="Clouds and wind over the coast and among the Himalayas, and flying in the rain, from behind and from above" src=".github/screenshots/weather.webp">

- Clouds from satellites, rain from radars and wind from 10 m to 12 km up, on the 2D and the 3D map.

### Any time of day

<img alt="Flying at sunset, by day and at night" src=".github/screenshots/daylight.webp">

- A real time of day, with its sun, sky and light, as well as night.

### ADS-B

<img alt="Air traffic over a coast in 3D, the ADS-B radar over the FPV view, and an airliner's details on the 2D map" src=".github/screenshots/adsb.webp">

- Live air traffic in every view, colored by how near it is: green, yellow, then red.
- A radar with each aircraft's height above or below yours. Click one for its callsign, type, speed and climb.
- From the internet, your own receiver or the vehicle's, with spoken warnings if you like.

### Propagation

<img alt="The ground in red where it is as high as the vehicle, and a dashed line around where its radio reaches" src=".github/screenshots/propagation.webp">

- How far your radio reaches at the height you fly at, by line of sight over the real terrain and the Earth's curve.
- The ground in color by how close it comes to the vehicle, or by its own height.
- How far the battery still takes you, around home and around the vehicle.

### Plan

<img alt="PLAN: a mission in 3D, with its fences, rally points and terrain profile" src=".github/screenshots/plan.webp">

- Missions, fences and rally points, checked against the terrain and the fence as you draw.
- Survey grids with camera footprints, a terrain profile, and mission files that Mission Planner reads too.
- Some 90 map providers, your own WMS, WMTS and custom maps, and offline maps to take to the field.

### Setup

<img alt="SETUP: Sensor Calibration" src=".github/screenshots/calibration.webp">

<img alt="SETUP: Motor Setup" src=".github/screenshots/setup.webp">

- Firmware, calibration, radio, motors, servos, flight modes, failsafes, batteries, OSD, joystick and gimbals.
- Every parameter with its description, range and default, with search, compare and favorites.
- DroneCAN, RTK injection, SiK radios, TitanLRS, MAVFTP, and logs with graphs, FFT and automatic analysis.

### Review your logs

<img alt="The UAV Log Viewer: graphs of a flight, and the flight replayed in 3D" src=".github/screenshots/log-viewer.webp">

<img alt="PID Review of a flight" src=".github/screenshots/pid-review.webp">

<img alt="Filter Review, MAGFit, Hardware Report and Filter Tool" src=".github/screenshots/logs.webp">

- Graph anything in a log and replay the flight in 3D, in the UAV Log Viewer.
- Hardware Report, MAGFit, Filter Review, PID Review and Filter Tool, ported from [ArduPilot's web tools](https://github.com/ArduPilot/WebTools) and built into the app.
- See what is fitted to the vehicle, calibrate its compasses from a flight, and try filters against the noise it flew with.
- What you change is saved as a parameter file.

### Simulate

<img alt="SITL: pick a vehicle and a place, and press Start" src=".github/screenshots/simulation.webp">

<img alt="SITL: what each of a swarm's planes prints, and the camera of the first" src=".github/screenshots/swarm.webp">

<img width="42%" alt="The simulated camera in the rain, with the HUD over it" src=".github/screenshots/sim-rain.webp"> <img width="56%" alt="The simulated camera turning past the setting sun towards a mountain" src=".github/screenshots/sim-sunset.webp">

- ArduPilot's own simulator built in: pick a vehicle and a place, press **Start**.
- Wind, turbulence, speed, swarms, and a simulated TitanLRS link with range and fading.
- A synthetic video feed with incredible lifelike visuals including raindrops with realtime weather on.

### On a phone or a tablet

<img alt="Connection, with the code a phone scans to join the computer, over a plane in Chase" src=".github/screenshots/join.webp">

- **Join a computer**: scan its code and the phone shows the same flight, with video. The computer decides who has control.

<img alt="FLY on an Android tablet and an Android phone" src=".github/screenshots/devices.webp">

- A phone has a layout made for touch, where commands that matter are sent by sliding. A tablet has the full interface, or that one if you
  choose it.
- The Android app connects by itself too, over USB, UDP and TCP.

### In your colors

<img alt="Recon, Aviator, Neon Dusk and Glacier" src=".github/screenshots/themes.webp">

Seven themes, each dark and light: Titan Dynamics, Aviator, Recon, Glacier, Neon Dusk, Burnt Kermit and Dark Rouge. A theme
is a folder with a JSON file: [write your own](docs/themes.md).

### Swarm

<img alt="FLY with 24 planes: the swarm's list, two of them in 3D, and the vehicles in Connection" src=".github/screenshots/swarm-fly.webp">

- Tick the vehicles you want and set their mode, arm, disarm or send them home together, with a delay between them if you like.
- **Formation** keeps the rest in their places beside a leader, and **Follow the Leader** sends them along its path.
- Stacked orbits for planes and stacked loiters for copters, each at its own height.

### And

- **Connections:** serial, TCP, UDP, WebSocket, Bluetooth LE and WinUSB, auto-connect, discovery on the network, MAVLink
  signing, and mirrors to other ground stations.
- **Video:** RTSP, UDP, MJPEG, HLS, capture cards and GStreamer pipelines, with the HUD recorded over it.
- **Extend it:** [JavaScript plugins](docs/plugins.md) with permissions, and [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner)'s Python scripts.

## Install

| | |
|---|---|
| **Windows** 10 or later | `TitanGCS-…-win-x64-setup.exe`, or the `.zip` to run without installing |
| **macOS**, Apple silicon | `TitanGCS-…-mac-arm64.dmg` |
| **Linux**, x64 | `TitanGCS-…-linux-x86_64.AppImage`, or the `.deb` |
| **Raspberry Pi 5**, 64-bit OS | `TitanGCS-…-linux-arm64.deb`, or the `.AppImage` |
| **Android** 8 or later | `TitanGCS-…-android.apk` |

Get them from the [latest release](https://github.com/Titan-Dynamics/TitanGCS/releases/latest), or the newest changes from
the [development build](https://github.com/Titan-Dynamics/TitanGCS/releases/tag/development-build). To update,
install the newer one over it.

The installers are not signed yet, so the system asks the first time:

- **Windows:** in SmartScreen choose **More info**, then **Run anyway**.
- **macOS:** open System Settings > **Privacy & Security** and choose **Open Anyway**.

### Where it runs

| | Status | Notes |
|---|---|---|
| Windows x64 | ✅ In use | |
| macOS, Apple silicon | ✅ In use | |
| Linux x64 | 🧪 Built, needs testers | |
| Raspberry Pi 5 | 🧪 Built, needs testers | 64-bit Raspberry Pi OS, Bookworm or later |
| Android 8 or later | 🧪 Early | USB serial, UDP and TCP links |
| Chrome and Edge | 🧪 Early | USB serial, Bluetooth and WebSocket links. UDP, TCP, SITL and scripts need the desktop app |
| iPhone and iPad | 🧪 Early | In the browser, joined to a computer |
| macOS, Intel | ❌ | No build |

## Build from source

You need [Node.js](https://nodejs.org) 22.12 or later (24 LTS is best; 25 and later no longer ship corepack). No compiler
is needed.

```bash
git clone https://github.com/Titan-Dynamics/TitanGCS.git
cd TitanGCS
corepack pnpm install
corepack pnpm dev
```

| Command | What it does |
|---|---|
| `corepack pnpm dev` | The app from source, reloading as you change it |
| `corepack pnpm package` | Installers for your system, in `apps/desktop/release` |
| `corepack pnpm web` | The browser app, at http://localhost:5180 |
| `corepack pnpm --filter @tgcs/mobile apk` | The Android app; needs JDK 21 and the Android SDK |
| `corepack pnpm check` | Types, lint and unit tests |

[docs/engineering.md](docs/engineering.md) says how it is put together, [AGENTS.md](AGENTS.md) has the rules and the other
commands, and [docs/adr](docs/adr) why things are as they are.

## How far along it is

Version 0.5 is a preview: keep a ground station you trust at hand while you fly with it. Each feature of [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner) has
a row in the [parity matrix](spec/docs/07-parity-matrix.md) with the test that proves it, or what is still missing. The
Titan Planner bugs found and fixed on the way are in [docs/parity](docs/parity).

Something wrong or missing? TOOLS > Help > **Report a problem** opens an [issue](https://github.com/Titan-Dynamics/TitanGCS/issues)
with your version filled in.

## Data and credits

- [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner) and
  [Mission Planner](https://github.com/ArduPilot/MissionPlanner), which this is built on, and
  [ArduPilot](https://ardupilot.org), whose [firmware](https://firmware.ardupilot.org/), simulator and
  [terrain heights](https://terrain.ardupilot.org/) (SRTM) it uses
- Log reviews: [ArduPilot WebTools](https://github.com/ArduPilot/WebTools)
- Motor diagrams: [ArduPilot documentation](https://ardupilot.org/copter/docs/connect-escs-and-motors.html) (CC BY-SA 3.0)
- Terrain heights on the map: [Mapzen's terrain tiles](https://registry.opendata.aws/terrain-tiles/) on AWS
- Live traffic: [adsb.fi](https://adsb.fi) open data, for personal, non-commercial use
- Airports: [OurAirports](https://ourairports.com/data/) (public domain). US flight restrictions: [FAA](https://tfr.faa.gov/)
- Weather: clouds from [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) and [EUMETSAT](https://view.eumetsat.int), rain from
  [RainViewer](https://www.rainviewer.com), wind from NOAA's GFS and forecasts from [Open-Meteo](https://open-meteo.com).
  RainViewer and Open-Meteo are for non-commercial use
- Map imagery belongs to its providers, who are named on the map

## License

[GPL v3](COPYING.txt), as [Titan Planner](https://github.com/Titan-Dynamics/TitanPlanner).
