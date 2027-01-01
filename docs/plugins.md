# Plugins

A plugin extends TitanGCS without modifying it. It is a folder of JavaScript inside the data folder's `plugins` directory,
loaded at startup. There is no build step and no change to the app's source.

## Install a plugin

A plugin comes as a zip file or as a folder. Installing either is simple.

1. Download the plugin. From GitHub, use the zip on the plugin's Releases page, or **Code > Download ZIP**.
2. In TitanGCS, open the Plugin Manager: press **Ctrl+P** (**Cmd+P** on macOS), or go to **SETTINGS > Plugins**.
3. Click **Open Folder**. The plugins folder opens in your file manager.
4. Put the plugin in that folder:
   - **Zip:** move the `.zip` file in as it is. Do not unzip it.
   - **Folder:** move the whole folder in. `plugin.json` must be directly inside it, e.g. `plugins/my-plugin/plugin.json`.
5. Back in the Plugin Manager, click **Refresh**. The plugin appears in the list.
6. Switch the plugin on. The app lists the permissions it asks for; click **Run** to accept.

To update a plugin, replace its zip or folder with the new one, keeping the same name, and click **Refresh**. To remove
one, switch it off and delete its zip or folder.

Only install plugins from sources you trust. A plugin with the matching permissions can command the vehicle and write
parameters. If a plugin does not appear or does not start, click **Errors** in the Plugin Manager.

The rest of this page is for plugin authors. Details of how the app reads the folder are under
[Installing](#installing).

## Write a plugin

**If your plugin needs something the plugin API does not expose** (a call, an event, a data point, a UI extension point), do
not patch the app. Open an issue at <https://github.com/Titan-Dynamics/TitanGCS/issues> describing the plugin and what is
missing, and we can discuss adding it to the API.

## Reference

| What | Where |
|---|---|
| API type definitions (`PluginHost`, manifest schema) | `packages/plugins/src/api.ts` |
| The example that comes with the app: Terrain Radar | `packages/plugins/examples/terrain-radar/` |

## Capabilities

A plugin can add its own UI to the app, read telemetry, command vehicles, read and write parameters and missions, read
logs, and connect to any online service it needs. The table lists everything a plugin can do and the `host` API that provides it.
Calls that act on a vehicle, the plan, logs or the simulator need a permission declared in `plugin.json` (see Permissions).

| A plugin can | API |
|---|---|
| Add a full-page screen to the left navigation rail, with its own icon | `host.ui.addScreen` |
| Add a tab to the FLY screen | `host.ui.addTab` |
| Add entries to the map and HUD context menus | `host.ui.addMapMenu`, `addPlanMenu`, `addHudMenu` |
| Show dialogs and toasts, speak, and post severity-tagged messages to the Messages list and the HUD | `host.ui.message`, `confirm`, `prompt`, `toast`, `speak`, `notify` |
| Read the selected vehicle's state and subscribe to MAVLink messages from all vehicles | `host.cs`, `host.mavlink.subscribe` |
| Send MAVLink messages and commands, set mode, arm, guided fly-to | `host.mavlink.send`, `command`, `setMode`, `arm`, `flyTo` |
| Read and write parameters | `host.params.get`, `set` |
| Read and edit the plan on the PLAN screen; read and write a vehicle's mission | `host.plan`, `host.mission` |
| Draw points, lines, areas and circles on the FLY and PLAN maps as Cursor on Target (CoT) objects, share them with TAK, and read the objects TAK sends; read POIs and terrain elevation | `host.map.set`, `tak`, `pois`, `elevation` |
| Add text items to the HUD, draw on it, and hide its built-in elements | `host.hud.addItem`, `onPaint`, `hide`, `setIcon` |
| Provide values that the user can select to display on the Dashboard | `host.dashboard.addValue` |
| Read log files (.tlog, .bin, .log, .ulg) | `host.logs` |
| Connect to any service on the internet or the local network, over HTTP(S) or WebSocket | `fetch`, `WebSocket`, `host.net` |
| Start and stop SITL (desktop only) | `host.sitl` |
| Record from the microphone, for example for speech-to-text | `host.audio.record` |
| Store persistent settings | `host.settings` |
| Run a program of its own on the computer, with files, serial ports and sockets (desktop only) | `native` in `plugin.json`, `host.native` |
| Have the app connect to a vehicle and a video stream it serves, as the app joins its simulator | `host.link.offer`, `host.video.offer` |

A plugin keeps its own configuration UI inside its screen or its FLY tab.

A plugin runs from the moment it is enabled, regardless of which screen is open. Its `loop`, subscriptions, map layers, HUD
items and dashboard values keep updating while its own screen is hidden.

## Architecture

```
┌──────────────────────────────────────────────┐
│ Plugin                                       │
│ index.js in its own web worker               │
│ calls host.*, fetch, WebSocket               │
└──────────────────────┬───────────────────────┘
                       │ postMessage
                       ▼
┌──────────────────────────────────────────────┐
│ Renderer: PluginManager                      │
│ 1. checks the call against the plugin's      │
│    permissions                               │
│ 2. dispatches it over the app's RPC          │
│ 3. renders the plugin's UI contributions     │
└───────┬──────────────┬───────────────┬───────┘
        │ RPC          │ RPC           │ RPC
        ▼              ▼               ▼
┌──────────────┐ ┌─────────────┐ ┌─────────────┐
│ Link host    │ │ Services    │ │ Main        │
│ vehicles,    │ │ logs, HTTP, │ │ settings    │
│ MAVLink,     │ │ WebSocket,  │ │             │
│ params,      │ │ elevation,  │ │             │
│ missions     │ │ SITL        │ │             │
└──────────────┘ └─────────────┘ └─────────────┘
```

- **Isolation.** Each plugin runs in its own web worker. It has no DOM, filesystem or Node access; every `host.*` call is a
  message to the renderer, and its `fetch` and `WebSocket` are carried by the app. A crash or hang affects only that plugin. A worker that misses four consecutive
  pings (3 s apart) is terminated and its contributions are removed.
- **Permission checks.** Every call is listed in `CALLS` (`packages/plugins/src/host.ts`) with the permission it requires.
  A call without that permission is rejected before dispatch. Implementations are in `packages/ui/src/plugins/calls.ts` and
  use the same RPC paths as the app's own UI, so a command goes through the link host and the vehicle's ACK is returned to
  the plugin.
- **User consent.** No plugin runs on a fresh install. Enabling one shows its requested permissions and app settings for
  approval. If a later version requests more, the user is prompted again.
- **UI contributions are rendered by the app.** Controls, menu entries, markers, HUD items and tiles are declared as data and
  drawn with the app's components, so they match the active theme. A plugin's custom HTML page is rendered in a sandboxed
  iframe served from an origin of the plugin's own. It can run a script file of the plugin, which reaches nothing of the app
  or of other plugins; it talks to the worker by messages.
- **Native parts are not isolated.** A plugin that names a `native` file gets a process of its own, started by the main
  process, with Node and full access to the computer (see [Native part](#native-part)). It talks to the plugin's worker by
  messages and to nothing else in the app. The consent prompt says so, in its own words, before the plugin first runs.
- **Cleanup.** When a plugin is disabled or terminated, its screens, markers, HUD items, dashboard values and subscriptions
  are removed, and pending commands are not retried. Its native part is asked to stop and ended after 3 s; links and video it
  offered are closed.
- **Unattended sends.** A plugin with `vehicle.send`, `params.write` or `mission.write` can send from its loop without user
  interaction. The consent prompt states this. The app does not retry on the plugin's behalf and always returns the vehicle's
  response.

## Plugin structure

A plugin is a folder containing `plugin.json` and an entry module (`index.js` by default), which may import other files in
the folder. Terrain Radar, [below](#example-plugin-terrain-radar), is a complete one.

### Installing

The steps are in [Install a plugin](#install-a-plugin). The plugins folder takes a plugin in either form:

| Form | Use |
|---|---|
| A folder, e.g. `plugins/my-plugin/` | Development. A symlink to a folder works, so the plugin can stay in its own repository |
| A zip file, e.g. `plugins/my-plugin.zip` | Distribution as a single file |


- The folder name, or the zip's name without `.zip`, is the plugin's id. Its settings and dashboard values are stored under
  that id, so keep it the same between versions.
- A zip must have `plugin.json` at its top level, or inside a single top-level folder (as in a zip of a folder, or GitHub's
  "Download ZIP"). Hidden files and `__MACOSX` are ignored. Limits: 2000 files, 500 MB unpacked.
- The app unpacks a zip into `plugins/.zip/<id>/` and unpacks it again when the zip file changes. Deleting the zip removes
  the unpacked copy.
- If a folder and a zip have the same id, the folder is used.
- Errors are shown under the Errors button. `host.log` writes to the devtools console.
- TitanGCS ships with an example plugin, Terrain Radar, installed at `plugins/terrain-radar/` and disabled by default.
  App updates overwrite this folder, so local edits to it are lost. To modify the example, copy the folder to a new name
  and edit the copy.

### Lifecycle

The module's default export may define:

| Hook | Called |
|---|---|
| `init(host)` | First. Return `false` to abort loading |
| `loaded(host)` | After `init`. Register UI contributions here. Return `false` to abort |
| `loop(host)` | `loopRateHz` times per second (max 100). Not re-entered while a previous call is running |
| `exit(host)` | When the plugin is disabled |

### plugin.json

```json
{
  "name": "Orbit Helper",
  "version": "1.2.0",
  "author": "A. Pilot",
  "repository": "https://github.com/a-pilot/orbit-helper",
  "main": "index.js",
  "api": 3,
  "permissions": ["vehicle.send"]
}
```

The schema is strict: an unknown key fails validation and the plugin is listed as unreadable with the reason.

| Key | Description |
|---|---|
| `name` | Display name. Required |
| `version` | [Semantic version](https://semver.org), e.g. `1.4.2` or `2.0.0-beta.1`. Defaults to `1.0.0`. Anything else fails validation |
| `author` | Shown in the plugin list |
| `repository` | HTTPS URL of the plugin's source repository, e.g. `https://github.com/owner/repo`. Optional. Shown as a link in the plugin list |
| `main` | Entry module. Defaults to `index.js`. May import sibling files |
| `native` | A `.js`, `.cjs` or `.mjs` file of the plugin that runs as a program of its own. Optional. Needs the permission `native`. See [Native part](#native-part) |
| `api` | API version the plugin targets. Currently `3` (`2` and below have no native part and no offers). A plugin targeting a newer version than the app supports is not loaded |
| `permissions` | See below |
| `settings` | App settings the plugin reads and writes by their own keys. The plugin's own settings do not need declaring |

### Permissions

| Permission | Grants |
|---|---|
| `vehicle.read` | `mavlink.subscribe` |
| `vehicle.send` | `mavlink.send`, `command`, `setMode`, `arm`, `flyTo` |
| `params.write` | `params.set` |
| `plan` | `plan.items`, `plan.add`, `plan.set` |
| `mission.write` | `mission.read`, `mission.write` |
| `logs.read` | `logs.list`, `logs.open` |
| `sitl` | `sitl.status`, `sitl.start`, `sitl.stop` |
| `tak` | `map.tak`, and `share: true` in `map.set` |
| `microphone` | `audio.record`, and `getUserMedia({ audio })` in the plugin's page |
| `camera` | `getUserMedia({ video })` in the plugin's page |
| `native` | The `native` file of `plugin.json`, `host.native` |
| `connect` | `host.link.offer`, `host.video.offer` |

`host.cs`, `params.get`, network access, and all other UI, map, HUD and dashboard calls need no permission.

## Example plugin: Terrain Radar

The example the app comes with: the ground ahead of the aircraft, colored by how far below it is. Its source is
`packages/plugins/examples/terrain-radar/`, and the same four files are in your plugins folder (`terrain-radar/`).

**Do not edit `plugins/terrain-radar/` in place.** App updates overwrite it. Copy the folder to a new name (e.g.
`plugins/my-radar/`) and edit the copy. The copy is a separate plugin with its own id and settings, and updates do not
touch it.

Twice a second it takes the aircraft's position, height above sea level and ground track from `GLOBAL_POSITION_INT`, lays a
110° fan of 11 × 10 cells ahead of it out to the chosen range, and asks the app for the ground under each. A cell is red
where the ground is within the warning margin of the aircraft's height (or above it), amber within the caution margin, green
up to three times that, and not drawn beyond. A cell without elevation data is grey, and is never counted as clear. The
red, amber and green are the plugin's own, on the map and in the tab; every other color is the theme's.
While the vehicle is not armed it is in standby: on the ground everything ahead is within the margins, so nothing is drawn
and nothing warned of.

| File | Runs in | What it does |
|---|---|---|
| `plugin.json` | | Name, version, and the one permission it needs: `vehicle.read` |
| `index.js` | The worker | The plugin: reads telemetry, asks for the ground, and shows the result |
| `radar.js` | The worker | The maths alone (the fan's cells, a cell's level, the terrain on the track), imported by `index.js` |
| `page.js` | The tab's page | Draws the track-up radar on a canvas from what `index.js` sends it |

| Feature | API used |
|---|---|
| The fan on the FLY map: a polygon for each cell | `map.set` |
| A tab in FLY with a page of its own, in the theme's tokens: readings beside the scope, and a bar of range buttons, margins and switches | `ui.addTab`, `page`, `update`, `onEvent` |
| The track-up scope (the ground as a field of dots, rings, a compass rim, the terrain on the track), drawn by the page's own script | `page(html, css, 'page.js')`, `send`, `plugin.onMessage` |
| Position, height and track from telemetry | `mavlink.subscribe` |
| The ground under 111 places at a time | `map.elevation` |
| "TERRAIN 30 s" on the HUD while terrain is on the track | `hud.addItem` |
| The lowest clearance in the fan as a dashboard value | `dashboard.addValue` |
| One warning each time terrain comes onto the track: Messages list, HUD, speech. Standby while not armed | `ui.notify`, `cs` |
| Range, margins and switches kept between runs | `settings.get`, `set` |


Tests: `packages/plugins/test/plugins.test.ts` (the maths, and the plugin against a mock host),
`packages/services/test/plugins.test.ts` (put into the folder, and replaced by a newer app's) and `apps/desktop/tests/plugins.spec.ts` (in the built
app). After changing the example run `corepack pnpm gen:plugins`: the app carries its files as
`packages/services/src/plugins/examples.json`, and a unit test fails while the two differ.

## API details

### Screens and tabs

```js
const screen = host.ui.addScreen({ id: 'main', title: 'Orbit', icon: 'compass' })
```

A screen appears in the left rail below the built-in screens (under More on a phone, and in Search). `icon` is either the name
of a built-in icon (`packages/ui/src/theme/icon-shapes.ts`) or an SVG path `d` string on a 24 × 24 grid, stroked in the text
color. Keep the title to about six characters. `addTab` (FLY) returns the same `Screen` object.

Content is one of:

- **Controls**: `screen.set([{ type: 'value', label: 'Radius', value: 50 }, ...])`. Types: text, value, gauge, button, check,
  field, select, table, row, card (see `Control` in `api.ts`). Rendered by the app.
- **Custom page**: `screen.page(html, css, script)`. The HTML is sanitized: `<script>`, `on…` attributes and URLs other than `#`
  and `data:` images are stripped. Simple pages need no script; events are forwarded to the worker:

```js
screen.page(`<h1>Orbit</h1>
  <div class="card row"><span id="alt" class="big n">---</span><button class="primary" data-on="go">Orbit Here</button></div>`,
  '.card{max-width:320px}')
screen.onEvent((e) => { if (e.name === 'go') start() })     // { name, type: 'click' | 'input' | 'change' | 'submit' | 'show', value, checked, fields, data }
screen.update({ '#alt': '52.0', '#state': { text: 'Flying', class: 'gn' } })   // keyed by CSS selector
```

- `data-on="name"` on an element forwards its events to `onEvent`: clicks on it or its children; `value` for an input as it
  changes; `fields` for a form on submit. Add `data-reset` to a form to clear it after submit.
- `update` patches the rendered page in place (`text`, `html`, `value`, `class`, `attr`) without re-rendering, so input focus
  and typed text are preserved.
- A hidden page receives no updates. When it becomes visible, `onEvent` receives `{ type: 'show' }`; call `page` again with
  current content.

#### Page script

For anything the forwarded events do not cover (hold-to-talk, drag, canvas, charts, keyboard handling, custom controls), give
the page a script. It is a file of the plugin, loaded as an ES module after the HTML is in place:

```js
// index.js (worker)
screen.page('<canvas id="plot"></canvas><button id="talk">Hold to talk</button>', 'canvas{width:100%}', 'page.js')
screen.onMessage((m) => { if (m.talk === 'down') startRecording() })
screen.send({ points: [1, 2, 3] })

// page.js (runs in the page)
import { draw } from './plot.js'                      // other files of the plugin can be imported
const talk = document.getElementById('talk')
talk.addEventListener('pointerdown', () => plugin.send({ talk: 'down' }))
for (const type of ['pointerup', 'pointercancel']) talk.addEventListener(type, () => plugin.send({ talk: 'up' }))
plugin.onMessage((m) => draw(document.getElementById('plot'), m.points))
plugin.onRender(() => { /* screen.page() replaced the HTML: look elements up again */ })
```

- The path is relative to the plugin's main file. The script runs once per page load; `plugin.onRender` fires when
  `screen.page` replaces the HTML later.
- `plugin.send(data)` goes to `screen.onMessage`; `screen.send(data)` goes to `plugin.onMessage`. Data is structured-cloned.
  Messages sent before the script has registered `onMessage` are queued for it. A hidden page receives none: resend state on
  the `show` event.
- The page has an origin of its own, one per plugin. It cannot reach the app, `host` or another plugin's page. It has its own
  `localStorage`, IndexedDB and Cache storage.
- Device access follows the manifest: with the `microphone` permission the page can call
  `navigator.mediaDevices.getUserMedia({ audio: true })`, with `camera` `{ video: true }`. Without the permission the browser
  refuses. The system asks the user the first time.
- The page's content policy: scripts, styles, fonts and workers load only from the plugin's own files; images also from
  `data:` and `blob:`. The page can `fetch` and open WebSockets to any server, but as a browser page: the server must allow
  it (CORS). Use `fetch` in the worker for servers that do not.
- In the browser and Android builds the page has no origin and no script.
- The page shares the interface's thread. Keep heavy work in the worker, or in a `Worker` the plugin starts from there.
- A pointer pressed in the page and released over the app arrives as `pointercancel` on the pressed element. Handle
  `pointerup` and `pointercancel` alike.
- `data-on` forwarding and `screen.update` keep working alongside a script.

Theme tokens are available in the page as CSS variables and update when the theme changes: every token as `--tk-…`
(`docs/themes.md`), plus the aliases below. Do not hard-code colors.

| Variable | Use |
|---|---|
| `--k`, `--p1` … `--p4`, `--sep`, `--line`, `--line-card` | Background levels (window to pressed button) and borders |
| `--t1`, `--t2`, `--t3` | Text: primary, secondary, tertiary |
| `--cy`, `--on-cy` | Accent, and text on accent |
| `--gn`, `--yl`, `--rd` | Good, caution, warning |
| `--r2`, `--r3`, `--r4`, `--font`, `--mono` | Corner radii and fonts |

Base styles cover `body`, headings, `button` (`.primary`, `.danger`), `input`, `select` and `table`. Utility classes: `.card`,
`.row`, `.col`, `.grid`, `.grow`, `.n` (tabular figures), `.big`, `.t2`, `.t3`, `.gn`, `.yl`, `.rd`, `.cy`.

### Vehicles

```js
host.cs.alt                                              // selected vehicle's state, in the user's display units; undefined if unknown
host.vehicle, host.vehicles, host.onVehicle(cb)          // { key, sysid, compid, firmware }
const off = host.mavlink.subscribe(['ATTITUDE'], (m) => use(m.data.roll))   // rate-limited to 50 Hz per message name per vehicle
await host.mavlink.send('LED_CONTROL', { target_system: 1, ... })           // fields as in the MAVLink definition
const answer = await host.mavlink.command(400, [1])      // COMMAND_LONG: { outcome: 'accepted' | 'rejected' | 'timeout' | 'sent', result, text }
await host.mavlink.setMode('RTL'); await host.mavlink.arm(true); await host.mavlink.flyTo({ lat, lng }, 50)
await host.params.set('WP_RADIUS', 5)
```

Each call accepts an optional vehicle as its last argument and defaults to the selected vehicle.

### Maps

Map drawing uses the Cursor on Target (CoT) object model, the one TAK uses, so plugin objects and TAK objects are
interchangeable. `host.map.set(group, objects, options)` replaces the objects of one group; an empty list removes the group.

```js
host.map.set('sites', [
  { id: 'lz1', at: { lat, lng }, name: 'Landing Zone 1', remarks: 'Grass, clear of wires' },   // point
  { id: 'route', line: [a, b, c], color: '{status.good}', width: 2 },                          // line
  { id: 'keepout', polygon: [p1, p2, p3], name: 'Keep Out', color: '#ff3b30', opacity: 0.2 },  // area
  { id: 'ring', at: { lat, lng }, radius: 500 },                                               // circle, meters
], {
  on: ['plan'],                       // FLY and PLAN when omitted
  share: true,                        // also send to TAK (permission: tak)
  onSelect: (id) => show(id),         // the user clicked one of the group's objects
})
const objects = await host.map.tak()  // what TAK has sent (permission: tak); same shape, id is the CoT uid
```

| Field | CoT | Notes |
|---|---|---|
| `id` | `uid` | Unique within the group. Shared objects are sent as `tgcs.<plugin>.<group>.<id>` |
| `at` | `point` | Optional for a line or an area: defaults to the centroid |
| `type` | `type` | Optional. Defaults: `b-m-p-s-m` (point), `u-d-f` (line, area), `u-d-c-c` (circle). Set it for anything else, e.g. `a-f-G-U-C` |
| `name`, `remarks` | `contact callsign`, `remarks` | The name is the map label; remarks show in the tooltip |
| `course`, `speed` | `track` | Degrees, m/s |
| `line`, `polygon`, `radius` | `link point`, `shape/ellipse` | ATAK drawing conventions |
| `color`, `fill`, `opacity`, `width` | `strokeColor`, `fillColor`, `strokeWeight` | Any CSS color, or a theme token in braces: `'{status.good}'`. Tokens are resolved to RGB before sending to TAK |

How objects are drawn:

- A unit (`type` starting `a-`) gets its MIL-STD-2525 frame in the color of its affiliation, unless `color` is set.
- Everything else is drawn in `color`, or the theme's accent when none is set.
- Map Settings > Overlays > Cursor on Target hides all CoT objects, plugin and TAK alike.

Receiving from TAK (`host.map.tak()`):

- It is off until the user turns on "Receive CoT from TAK" in the Cursor on Target window (Tools). The app then listens on
  a TAK multicast group, `239.2.3.1:6969` unless changed there, and does so again each time it starts.
- While it is on it shows in the Connection panel, where the user can disconnect it.
- What a TAK server or device sends back on the TCP, UDP or serial connection of "Share CoT to TAK" is read too, while that
  is on. With neither on, `host.map.tak()` returns an empty list and no TAK objects are drawn.
- Only plain CoT XML and TAK Protocol version 1 are read. Objects that go stale are dropped.

Sending to TAK (`share: true`):

- Shared objects go out on the app's Cursor on Target output, repeated with each update round, and are deleted in TAK when
  the plugin removes them or stops.
- That output is "Share CoT to TAK" in the Cursor on Target window (Tools). It is off until the user turns it on, and is then
  kept; it sends to `239.2.3.1:6969` unless another destination is set there. While it is off, shared objects are drawn
  locally only, and the plugin is not told.
- The user can stop one plugin's sharing in the Cursor on Target window ("What is shared"). The plugin's objects are still
  drawn locally, and the plugin is not told.
- Sharing without the `tak` permission is refused with an error.

### HUD and dashboard

```js
const item = host.hud.addItem({ id: 'climb', label: 'CLIMB', place: 'top-left' })      // toggled under Plugin Items in the HUD menu
item.set('+1.2', 'good')
const value = host.dashboard.addValue({ id: 'glide', label: 'Glide Ratio', unit: ':1', decimals: 1 })
value.set(12.4)                                                                        // listed in Add Tile under the plugin's name
const pois = await host.map.pois()                                                     // [{ name, lat, lng }]
const [ground] = await host.map.elevation([{ lat, lng }])                              // meters AMSL, null where there is no data
```

Once added by the user, a dashboard value behaves like any built-in tile (trend, bar, gauge, alert levels). Tiles are keyed by
plugin folder name and value `id`; changing either orphans existing tiles.

`host.ui.notify('Radio 3 lost', 'critical')` adds a message to the selected vehicle's Messages list, prefixed with the plugin
name. Messages at `warning` or above (configurable via the Severity setting) also appear on the HUD. Severities are MAVLink's:
emergency, alert, critical, error, warning, notice, info, debug. Nothing is sent to the vehicle.

### Plan, mission, logs, SITL

```js
await host.plan.set(items)                              // plan: replaces the PLAN screen's mission as one undo step; not sent to the vehicle
const items = await host.mission.read()                 // mission.write: downloads from the vehicle, home is item 0
await host.mission.write(items)                         // uploaded once; rejects with the vehicle's error

const [newest] = await host.logs.list()                 // logs.read: { name, size, modified }, newest first
const log = await host.logs.open(newest.name)
const { rows, fields } = await log.rows(['ATT'], 0, 1000)
await log.close()

await host.sitl.start({ vehicle: 'copter', home: { lat: -35.36, lng: 149.16 } })   // sitl: resolves once the vehicle connects
await host.sitl.stop()                                  // status(): { running, starting, vehicle, model, connected }
```

### Microphone

```js
const recording = await host.audio.record()   // permission: microphone; the system asks the user the first time
const samples = await recording.stop()        // Float32Array, mono, 16 kHz, values from -1 to 1
// recording.cancel() ends it and discards the audio
```

- One recording at a time per plugin; starting another ends the first. A recording is capped at two minutes and ends when
  the plugin stops.
- The audio is not processed by the app. A plugin that wants speech-to-text brings its own, for example a Whisper model
  compiled to WebAssembly. WebAssembly is allowed in a plugin's worker.
- Inference blocks the thread it runs on. Run it in a `Worker` the plugin starts from one of its own files, or the app will
  stop the plugin as hung after 12 seconds without an answer.
- A worker the plugin starts has the browser's own `fetch`, which the app's content policy limits to the plugin's files. Pass
  anything it needs from the network through the plugin's main code.

### Network

A plugin can talk to any server: public web APIs, your own backend, or a device on the local network. Nothing is declared in
`plugin.json` and no permission is needed.

```js
// the standard globals work, in plugin code and in any library the plugin bundles
const r = await fetch('https://api.example.com/v1/wind?lat=1', { headers: { Accept: 'application/json' } })
const wind = await r.json()

const ws = new WebSocket('ws://192.168.1.20:9000/feed')
ws.onmessage = (e) => use(e.data)                       // string, or ArrayBuffer for binary
ws.onopen = () => ws.send('subscribe')

// the same through `host`, with a few extras
const answer = await host.net.fetch('http://192.168.1.20/status', { timeout: 120 })   // status, ok, headers, bytes, text(), json()
const socket = await host.net.connect('wss://feed.example.com/', ['v1'])              // resolves once open
socket.onMessage((data) => use(data))                   // string, or Uint8Array for binary
socket.onClose(({ code, reason }) => retry())
await socket.send('hello')
```

Requests are made by the app on the plugin's behalf, so the server does not need to send CORS headers and the app's content
security policy does not apply. Details:

- HTTP, HTTPS, WS and WSS, to any host and port. Redirects are followed.
- `fetch` request bodies are text (string, `URLSearchParams`, or bytes of text). Responses can be binary, up to 100 MB.
- Responses stream: `fetch(...).body` yields each part as the server sends it, so server-sent events and long downloads work;
  `text()` and `json()` wait for the whole body. An `AbortSignal` cancels the request. `host.net.stream(url, options)` is the
  same without the `Response` wrapper. The timeout applies to the status line only, not to the body.
- `fetch` times out after 30 s; `host.net.fetch` takes `timeout` in seconds (max 300). No cookies are stored or sent.
- Up to 32 WebSockets can be open at once across all plugins. Open sockets are closed when the plugin stops.
- Raw TCP and UDP sockets are not available in the worker; a [native part](#native-part) has Node's.
- In the browser build, requests are made by the browser, so CORS applies and plain HTTP/WS is blocked on an HTTPS page.

### Native part

For what a worker cannot do (a serial port, raw TCP or UDP, files, a server on a local port, a child process), a plugin can
carry a program of its own. It is a JavaScript file named in `plugin.json`, which the desktop app runs in a process of its
own with Node's modules, for as long as the plugin is enabled:

```json
{ "name": "My Radio", "main": "index.js", "native": "native.cjs", "api": 3, "permissions": ["native", "connect"] }
```

```js
// native.cjs: Node, in its own process
const dgram = require('node:dgram'), fs = require('node:fs'), path = require('node:path')
fs.appendFileSync(path.join(plugin.dataDir, 'log.txt'), 'started\n')   // a folder of the plugin's own
plugin.onMessage((m) => { if (m.ask === 'port') plugin.send({ port: 14555 }) })
plugin.onStop(async () => { /* close ports and files: 3 s, then the process is ended */ })

// index.js: the worker
host.native.onMessage(async (m) => {
  if (m.port) await host.link.offer({ name: 'My Radio', url: `udp://127.0.0.1:${m.port}` })
})
await host.native.send({ ask: 'port' })
```

- `plugin` is a global of the native part: `id`, `dataDir`, `send(data)`, `onMessage(cb)`, `onStop(cb)`. `host.native` is
  the worker's end: `send(data)`, `onMessage(cb)`, `openFolder()` (shows `dataDir` in the file manager). Data is
  structured-cloned, so typed arrays arrive as they are. Messages sent before the other end listens are queued (1000 at most).
- The native part starts before the worker's `init`. If it fails to load, or does not load within 20 s, the plugin does not
  run and the list shows why. If it ends by itself later, the plugin is stopped and the reason is shown.
- It is an ES module or CommonJS by its extension (`.mjs`, `.cjs`; `.js` follows the nearest `package.json`, CommonJS
  without one). It can `require` Node's built-in modules and files of the plugin. It cannot `require` the app's packages:
  bundle what it needs. Native modules (`.node`) must be N-API prebuilds for each platform the plugin supports; the process
  is Electron's, not plain Node.
- `plugin.dataDir` is `<data folder>/plugins-data/<plugin id>/`. It is made before the native part starts and is kept when
  the plugin is updated or removed.
- What it writes to its console goes to the app's log, prefixed with the plugin's id.
- It runs with the user's rights and nothing checks what it does. The consent prompt for a plugin with the `native`
  permission says so and its button is marked as dangerous. Only the desktop app runs native parts: in the browser and
  Android builds a plugin that has one does not start.

### Offering a vehicle and video

A plugin that serves MAVLink or video on an address (usually its native part, on a port of this computer) can have the app
connect to it, as the app connects to its own simulator. Both need the `connect` permission.

```js
const link = await host.link.offer({ name: 'My Radio', url: 'udp://127.0.0.1:14555' })   // or tcp://host:port
if (!link.connected) host.log('another vehicle is connected, or the connect was cancelled')
const video = await host.video.offer({ name: 'My Radio', url: 'rtsp://127.0.0.1:8554/cam' })
await link.withdraw()      // disconnects it; video.withdraw() stops the video if it is still the one playing
```

- `link.offer` opens the connect dialog and resolves when the vehicle is connected and, unless `getParams: false`, its
  parameters are read. `udp://` is an outbound UDP link: the app sends its heartbeat to the address first, so the server
  learns where to answer.
- An offer is not made while another link is open or connecting: it resolves with `connected: false`, and the user can
  connect by hand later. The user's own last address in the Connection settings is left as it was.
- While it is offered and has no link, the vehicle is listed by its name under **Available endpoints** in the Connection
  panel, with a Connect button: that is how a link the user closed, or one that was not made, is opened.
- `video.offer` adds the stream by its name to the Video presets (`rtsp://`, `udp://`, `tcp://` or `http://`, as in the
  Video settings). It begins by itself in the HUD once it is there and nothing else plays, as the simulator's does, and
  does not replace a stream that is playing.
- Offers are withdrawn when the plugin stops.

## Limitations

A plugin's worker and page cannot open windows, access the filesystem (other than logs through `host.logs`), or open serial
ports or raw TCP/UDP sockets: a [native part](#native-part) can, on the desktop app. No plugin can add to or modify the
app's built-in screens (SETUP, SETTINGS, the Actions tab), or register keyboard shortcuts. If you need any of these, open an
issue rather than patching the app.

Map drawing is limited to what a CoT object describes: points, lines, areas and circles with a name, a color and a line
width. There are no custom marker icons, images, or per-object HTML. TAK connections are plain TCP, UDP or multicast; TLS
connections to a TAK server with certificates are not supported.

## Porting a Titan Planner plugin

C# plugins cannot be loaded. They must be rewritten against `host`.

| Titan Planner | TitanGCS |
|---|---|
| `Init()`, `Loaded()`, `Loop()`, `Exit()`, `loopratehz` | `init`, `loaded`, `loop`, `exit`, `loopRateHz` |
| `Host.cs.alt` | `host.cs.alt` |
| `Host.comPort.MAV`, `MainV2.Comports` | `host.vehicle`, `host.vehicles` |
| `SubscribeToPacketType(id, f)` | `host.mavlink.subscribe(['ATTITUDE'], f)` |
| `sendPacket(new mavlink_x_t {...})` | `host.mavlink.send('X', {...})` |
| `doCommand(...)` | `await host.mavlink.command(number, params)`, returns the vehicle's ACK |
| `setMode`, `doARM`, `setGuidedModeWP` | `host.mavlink.setMode`, `arm`, `flyTo` |
| `setParam`, `MAV.param[...]` | `host.params.set`, `host.params.get` |
| `Host.AddWPtoList`, `InsertWP` | `host.plan.add(items, at)` |
| `Host.config[...]` | `host.settings.get`, `set` |
| `AddAction` | Not available. Put the button in the plugin's own screen or FLY tab |
| `FDMenuMap`, `FDMenuHud`, `FPMenuMap` | `host.ui.addMapMenu`, `addHudMenu`, `addPlanMenu`. `onSelect` receives the clicked position |
| A `TabPage` in `tabControlactions` | `host.ui.addTab(id, title)` |
| `AddPluginViewPage` | Not available. Put the page's content in the plugin's own screen (`host.ui.addScreen`) |
| `GMapOverlay` | `host.map.set` |
| `OnCustomPaint` | `host.hud.onPaint((ctx, width, height) => ...)` |
| `CustomEkfRenderer`, `CustomVibeRenderer` | `host.hud.setIcon` |
| `CustomMessageBox`, `InputBox` | `host.ui.message`, `confirm`, `prompt` |

## Extending the plugin API (TitanGCS maintainers)

To add a call:

1. Add it to `CALLS` in `packages/plugins/src/host.ts` with its required permission.
2. Implement it in `packages/ui/src/plugins/calls.ts`. The type checker enforces that every `CALLS` entry has an implementation.
3. Add the method to `PluginHost` in `api.ts` and to the worker-side proxy in `runtime.ts`.

To add a UI contribution type, add a `Kind` in `protocol.ts`, emit it from `runtime.ts`, and render it in
`packages/ui/src/plugins/parts.tsx` or `Screen.tsx`. Contributions are removed automatically when the plugin stops.

Bump `API` in `api.ts` when a plugin written for the new feature would fail on an older app. Document it here.
