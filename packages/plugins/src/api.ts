/**
 * What a plugin is written against. TP Plugin/Plugin.cs: Init, Loaded, Loop and Exit, and PluginHost. docs/plugins.md is the guide.
 *
 * A plugin runs in a worker of its own, whichever screen is open. It has no window and no files of its own: everything goes through
 * its host. What moves a vehicle, writes a parameter or a mission, changes the plan, reads logs or runs the simulator needs a
 * permission that its plugin.json names and the person gave. Any server may be asked (`host.net`, and the worker's own `fetch` and
 * `WebSocket`, which go the same way): that needs none.
 */
import { z } from 'zod'

/** The interface as it is now. A plugin.json that asks for a later one is not run. 1: what TP's plugins had. 2: screens, HUD items, dashboard values, the PLAN map, logs, missions, the network. 3: a native part, and a vehicle and a video the plugin offers. */
export const API = 3
export const permissions = {
  'vehicle.read': 'Read the messages of every vehicle',
  'vehicle.send': 'Send commands, modes and messages to vehicles',
  'params.write': 'Write parameters',
  plan: 'Read and change the plan on the PLAN screen',
  'mission.write': 'Read and write the missions of vehicles',
  'logs.read': 'Read the logs in the log folder',
  sitl: 'Start and stop the simulator',
  tak: 'Read what TAK sends, and share what it draws on the maps with TAK',
  microphone: 'Record from the microphone',
  camera: 'Use the camera',
  connect: 'Connect the app to a vehicle and a video stream at addresses it names',
  native: 'Run a program of its own with full access to this computer: its files, its devices and its network',
} as const
export type Permission = keyof typeof permissions

/** plugin.json, beside the plugin's main file. */
/** https://semver.org: three numbers without leading zeros, then a pre-release and build as they may be. */
export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/
export const manifest = z.strictObject({
  name: z.string().min(1),
  /** semantic versioning, as 1.4.2 or 2.0.0-beta.1: what an update is told by */
  version: z.string().regex(SEMVER, 'a version as 1.2.3 (semantic versioning)').default('1.0.0'),
  /** where its source is, and where a newer version is looked for */
  repository: z.string().regex(/^https:\/\/[^\s/]+\/\S+$/, 'an https address, as https://github.com/owner/repo').optional(),
  author: z.string().default(''),
  /** an ES module whose default export is a Plugin; it may import files beside it */
  main: z.string().regex(/^(?!\/)(?!.*\.\.)[\w./ -]+\.m?js$/, 'a .js or .mjs file in the plugin’s folder').default('index.js'),
  permissions: z.array(z.enum(Object.keys(permissions) as [Permission, ...Permission[]])).default([]),
  /**
   * A program of Node's that the desktop app runs in a process of its own while the plugin is on, with everything Node has: a .js, .cjs
   * or .mjs file in the plugin's folder. It needs the permission `native`. docs/plugins.md, Native part.
   */
  native: z.string().regex(/^(?!\/)(?!.*\.\.)[\w./ -]+\.[cm]?js$/, 'a .js, .cjs or .mjs file in the plugin’s folder').optional(),
  /** settings of the app it reads and writes under their own names; its own need no mention */
  settings: z.array(z.string()).default([]),
  /** the interface it was written for: API */
  api: z.number().int().min(1).default(1),
}).refine((m) => m.native === undefined || m.permissions.includes('native'), { path: ['native'], message: 'needs the permission native' })
export type Manifest = z.infer<typeof manifest>

export interface Plugin {
  /** Before anything else. false: it does not want to run, as in TP. */
  init?(host: PluginHost): boolean | void | Promise<boolean | void>
  /** The place to add to the interface. false takes it out again. */
  loaded?(host: PluginHost): boolean | void | Promise<boolean | void>
  /** `loopRateHz` times a second, 100 at most; the next one waits until this one is done. 0 or nothing: never. */
  loop?(host: PluginHost): void | Promise<void>
  loopRateHz?: number
  /** When it is turned off. What it added to the interface goes by itself. */
  exit?(host: PluginHost): void | Promise<void>
}

export interface LatLng { lat: number; lng: number }
export interface CommandAnswer { outcome: 'accepted' | 'rejected' | 'timeout' | 'sent'; result?: number | undefined; text: string }
export interface VehicleRef { key: string; sysid: number; compid: number; firmware: string }
export interface Message<T = Record<string, unknown>> { name: string; vehicle: VehicleRef; time: number; data: T }
/** MISSION_ITEM's fields; degrees and meters */
export interface MissionItem { command: number; frame: number; p1: number; p2: number; p3: number; p4: number; lat: number; lng: number; alt: number }
export type Off = () => void

export type Tone = 'good' | 'caution' | 'bad'
/** MAVLink's, from the worst: MAV_SEVERITY 0 to 7. */
export const severities = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'] as const
export type Severity = (typeof severities)[number]
/** What a tab or a page shows, from the top down. */
export type Control =
  | { type: 'text'; text: string; tone?: Tone | undefined }
  | { type: 'value'; label: string; value: string | number; tone?: Tone | undefined }
  | { type: 'gauge'; label: string; value: number; min: number; max: number; unit?: string }
  | { type: 'button'; label: string; onPress: () => void; look?: 'primary' | 'danger'; disabled?: boolean }
  | { type: 'check'; label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }
  | { type: 'field'; label: string; value: string; onChange: (value: string) => void }
  | { type: 'select'; label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }
  | { type: 'table'; columns: string[]; rows: (string | number)[][] }
  | { type: 'row'; items: Control[] }
  | { type: 'card'; title: string; items: Control[] }
export interface Panel { set(controls: Control[]): void; remove: Off }
export interface MenuItem { label: string; onSelect?: () => void; checked?: boolean; items?: MenuItem[] }
/** A right-click menu's item, told where the map was pressed (TP FDMenuMapPosition). */
export interface MapMenuItem { label: string; onSelect?: (at: LatLng) => void; checked?: boolean; items?: MapMenuItem[] }
export type HudPart = 'heading' | 'speed' | 'altitude' | 'attitude' | 'xtrack' | 'link' | 'aoa' | 'battery' | 'gps' | 'vibe' | 'ekf' | 'prearm' | 'wp' | 'wind'
/**
 * Something on the maps, in the terms of Cursor on Target (CoT), which TAK speaks: a place with a name, and for a drawing its line,
 * its area or its circle. What TAK sends is this too (`host.map.tak`), and what a plugin draws can be sent to TAK (`share`).
 *
 * `at` may be left out of a line and an area, whose middle it then is. `type`: CoT's ("a-f-G-U-C" a friendly unit on the ground),
 * for one that is more than a mark; with none it is a spot (b-m-p-s-m), a drawing (u-d-f) or a circle (u-d-c-c). `color` and `fill`:
 * as CSS has them, or one of the theme's by its token's name in braces, "{status.good}". `opacity`: of the fill, 0.2 with none.
 */
export interface MapObject {
  /** its own within the group; of one TAK sent, CoT's uid */
  id: string
  at?: LatLng
  type?: string
  /** written beside it: CoT's callsign */
  name?: string
  remarks?: string
  /** degrees and m/s, of one that moves */
  course?: number
  speed?: number
  line?: readonly LatLng[]
  polygon?: readonly LatLng[]
  /** meters: a circle around `at` */
  radius?: number
  color?: string
  fill?: string
  opacity?: number
  /** of the line, in pixels */
  width?: number
}
/** Which maps: both when left out. */
export type MapName = 'fly' | 'plan'
export interface MapOptions {
  on?: readonly MapName[]
  /** Also sent to TAK while the Cursor on Target output runs, and taken away there when it is no longer set. Permission: tak */
  share?: boolean
  /** One of the group's objects was pressed on a map: its id */
  onSelect?: (id: string) => void
}

/** One of the app's icons by its name ("chart", "radio", "cube": packages/ui/src/theme/icon-shapes.ts), or the `d` of a path drawn on 24 x 24, stroked in the text's color. */
export type IconShape = string
/**
 * Something pressed or changed in a screen's own page: the `data-on` of the element (or of the nearest one around it), what happened,
 * its value where it has one, and its `data-` attributes.
 */
export interface PageEvent { name: string; type: 'click' | 'input' | 'change' | 'submit' | /** the page came into sight; no name */ 'show'; value?: string; checked?: boolean; /** of a form that was sent, by their names */ fields?: Record<string, string>; data: Record<string, string> }
/** What changes in a page without setting it anew: by CSS selector, the text of what it finds, or more. */
export type PagePatch = Record<string, string | { text?: string; html?: string; value?: string; class?: string; attr?: Record<string, string | null> }>
/**
 * A tab of FLY or a screen in the list at the app's left. Either controls (`set`), or a page of its own (`page`): HTML and CSS that
 * the app shows in a frame apart from itself. What is pressed in it comes to `onEvent`, here in the worker; it runs no script but the one `page` names. The theme's
 * tokens are there as CSS variables (`var(--tk-accent-color)`, and the short names of docs/plugins.md), and follow the theme.
 */
export interface Screen extends Panel {
  /**
   * `script`: a file of the plugin beside its main file (`'page.js'`), run in the page as a module once the HTML is in. It has the page's
   * DOM and what a browser gives a page, and nothing of the app; `plugin.send(data)` and `plugin.onMessage(cb)` there talk with
   * `onMessage` and `send` here, and `plugin.onRender(cb)` tells it that `page` put other HTML in.
   */
  page(html: string, css?: string, script?: string): void
  /** to the page's script, while the page is shown; what is sent before the script listens waits for it */
  send(data: unknown): void
  /** what the page's script sent */
  onMessage(cb: (data: unknown) => void): Off
  /** to a page that is shown; one that is not is drawn from what `page` was last given as it comes into sight, and `onEvent` is told `show` */
  update(patch: PagePatch): void
  onEvent(cb: (e: PageEvent) => void): Off
}
export interface HudItem {
  /** `text`: nothing is drawn while it is empty */
  set(text: string, tone?: Tone): void
  remove: Off
}
export type HudPlace = 'top-left' | 'top-right' | 'left' | 'right' | 'bottom-left' | 'bottom-right'
export interface DashboardValue {
  /** NaN or nothing: not known */
  set(value: number | undefined): void
  remove: Off
}
export interface LogFile { name: string; /** bytes */ size: number; /** ms since 1970 */ modified: number }
export interface OpenLog {
  readonly kind: string
  /** messages */
  readonly count: number
  /** ms since the vehicle started */
  readonly start: number
  readonly end: number
  readonly types: readonly { name: string; count: number; fields: string[] }[]
  /** Rows `from` on of these types (all with none), 5000 at most at a time; `values` are in the order of `fields[type]`. */
  rows(types: readonly string[], from?: number, count?: number): Promise<{ total: number; rows: { timeMs: number; type: string; values: string[] }[]; fields: Record<string, string[]> }>
  close(): Promise<void>
}
/** `model`: the vehicle's own with none ("quadplane", "heli": the SITL screen's list). `home`: where the SITL screen starts, with none. */
export interface SitlStart { vehicle: 'copter' | 'plane' | 'rover' | 'sub'; model?: string; home?: { lat: number; lng: number; heading?: number }; speedup?: number; /** start from the default parameters */ wipe?: boolean }
export interface SitlState { running: boolean; /** a start is under way */ starting: boolean; vehicle?: string | undefined; model?: string | undefined; /** a vehicle of it is heard */ connected: boolean }
export interface FetchOptions { method?: string; headers?: Record<string, string>; body?: string; /** seconds to wait for the answer: 30 with none, 300 at most */ timeout?: number }
export interface FetchAnswer {
  status: number
  ok: boolean
  /** names in small letters */
  headers: Record<string, string>
  bytes: Uint8Array
  text(): string
  json(): unknown
}

/** A recording that goes on. `stop` ends it and gives what was heard: one channel at 16 kHz, each sample from -1 to 1. */
export interface Recording {
  stop(): Promise<Float32Array>
  /** ends it, and keeps nothing */
  cancel(): Promise<void>
}
/** A WebSocket to any server. */
export interface Socket {
  send(data: string | Uint8Array): Promise<void>
  close(): Promise<void>
  /** text as a string, binary as bytes */
  onMessage(cb: (data: string | Uint8Array) => void): Off
  /** once, when either side closed it or the connection was lost */
  onClose(cb: (e: { code: number; reason: string }) => void): Off
}

/** What a plugin offered the app, until it takes it back. */
export interface Offer {
  /** Takes it back: the connection is closed, or the video stopped, if the app still has it. */
  withdraw(): Promise<void>
}
/** A vehicle's MAVLink at an address: `udp://host:port` (the app sends there first, and is answered), or `tcp://host:port`. */
export interface LinkOffer { name: string; url: string; /** read the parameters once connected, as Connect does; true with none */ getParams?: boolean }
/** A video stream by its address, as the video settings take one: `rtsp://host:port/path`, `udp://host:port`, `tcp://host:port`. */
export interface VideoOffer { name: string; url: string }

export interface PluginHost {
  /**
   * The selected vehicle's state under TP's names, in the units the settings choose: `host.cs['roll']`. A value that is not
   * known is undefined. Nothing is asked of the vehicle by reading it.
   */
  readonly cs: Readonly<Record<string, unknown>>
  /** TP Host.comPort.MAV; undefined with nothing connected */
  readonly vehicle: VehicleRef | undefined
  readonly vehicles: readonly VehicleRef[]
  onVehicle(cb: (vehicle: VehicleRef | undefined) => void): Off

  readonly mavlink: {
    /** TP SubscribeToPacketType: every message of these names, at most 50 of each a second from each vehicle. vehicle.read */
    subscribe(names: readonly string[], cb: (m: Message) => void): Off
    /** One message as the fields of its definition. Nobody waits for an answer. vehicle.send */
    send(name: string, fields: Record<string, unknown>, vehicle?: VehicleRef): Promise<void>
    /** TP doCommand: COMMAND_LONG, with the vehicle's answer. vehicle.send */
    command(command: number, params?: readonly number[], vehicle?: VehicleRef): Promise<CommandAnswer>
    setMode(mode: string, vehicle?: VehicleRef): Promise<CommandAnswer>
    arm(arm: boolean, o?: { force?: boolean; vehicle?: VehicleRef }): Promise<CommandAnswer>
    /** Guided mode to a place, meters above home. vehicle.send */
    flyTo(at: LatLng, alt: number, vehicle?: VehicleRef): Promise<void>
  }
  readonly params: {
    /** as the planner has it, without asking the vehicle */
    get(name: string): Promise<number | undefined>
    /** params.write */
    set(name: string, value: number): Promise<void>
  }
  /** The mission on the PLAN screen, home left out. It is not written to the vehicle. Permission: plan */
  readonly plan: {
    items(): Promise<MissionItem[]>
    /** one step to undo; at the end, or before the item `at` */
    add(items: readonly MissionItem[], at?: number): Promise<void>
    /** these in place of all of it, as one step to undo */
    set(items: readonly MissionItem[]): Promise<void>
  }
  /** The mission in a vehicle, home (item 0) included as the vehicle has it. Sent once; what the vehicle refuses is the error. mission.write */
  readonly mission: {
    read(vehicle?: VehicleRef): Promise<MissionItem[]>
    write(items: readonly MissionItem[], vehicle?: VehicleRef): Promise<void>
  }
  /** The logs of the log folder (.tlog, .bin, .log, .ulg), newest first. logs.read */
  readonly logs: {
    list(): Promise<LogFile[]>
    /** by a name of `list`. Close it when done; those left open are closed when the plugin stops. */
    open(name: string): Promise<OpenLog>
  }
  /**
   * The simulator of the SITL screen (the desktop app alone), as its Start and Stop: one at a time, the app connected to it. `start`
   * ends what runs, and answers once a vehicle is heard or two minutes passed; a start that failed is the error. Permission: sitl
   */
  readonly sitl: {
    status(): Promise<SitlState>
    start(o: SitlStart): Promise<SitlState>
    stop(): Promise<void>
  }
  /** Any server, on the internet or the local network: nothing is named in plugin.json. The app makes the request, so no server has to allow it (CORS). */
  readonly net: {
    /** By http or https. 100 MB at most, and 30 s unless `timeout` asks for longer; redirects are followed. */
    fetch(url: string, options?: FetchOptions): Promise<FetchAnswer>
    /**
     * The same, answered as soon as the status and headers are there: `body` gives the answer as it comes (server-sent events, a long
     * download). `timeout` is for the status alone. `cancel` gives the request up, and ends `body` with an error. The worker's own `fetch` is this.
     */
    stream(url: string, options?: FetchOptions): Promise<{ status: number; ok: boolean; headers: Record<string, string>; body: ReadableStream<Uint8Array>; cancel(reason?: unknown): void }>
    /** A WebSocket, by ws or wss; the answer is the open connection. Those left open are closed when the plugin stops. */
    connect(url: string, protocols?: readonly string[]): Promise<Socket>
  }
  /** This computer's microphone. Permission: microphone */
  readonly audio: {
    /**
     * Starts to record; the system asks the person for the microphone the first time. Two minutes at most: what was heard until
     * then is what `stop` gives. One recording at a time for each plugin, and it ends when the plugin stops.
     */
    record(): Promise<Recording>
  }
  /**
   * The plugin's native part (plugin.json `native`), which the desktop app started before `init`: a program with Node's reach, in a
   * process of its own. In it, `plugin.send(data)` and `plugin.onMessage(cb)` talk with these. Permission: native
   */
  readonly native: {
    send(data: unknown): Promise<void>
    /** What it sent; what came before anything listened waits for the first that does. */
    onMessage(cb: (data: unknown) => void): Off
    /** Shows the folder the native part keeps its files in (`plugin.dataDir` there) in the system's file manager. */
    openFolder(): Promise<void>
  }
  /**
   * A vehicle the plugin reaches by itself (a radio, a simulator, a bridge) and serves at an address of this computer or the network:
   * the app connects to it as it does to the simulator it starts, unless another vehicle is connected already, when it is left to the
   * person (the Connection panel has it under its name). Permission: connect
   */
  readonly link: {
    /** Answers once the app is connected, or with why it could not; `connected` false: it was not tried, a vehicle is connected. */
    offer(o: LinkOffer): Promise<Offer & { connected: boolean }>
  }
  /** A video stream the plugin serves: it plays in the HUD from now on, in place of what played there. Permission: connect */
  readonly video: {
    offer(o: VideoOffer): Promise<Offer>
  }
  readonly settings: {
    get(key: string): Promise<string | undefined>
    set(key: string, value: string | null): Promise<void>
  }

  readonly ui: {
    /** TP FDMenuMap, FDMenuHud and FPMenuMap. Adding one with the same label replaces it. */
    addMapMenu(item: MapMenuItem): Off
    addHudMenu(item: MenuItem): Off
    addPlanMenu(item: MapMenuItem): Off
    /** A tab of the FLY screen, kept in the person's arrangement under `id` */
    addTab(id: string, title: string): Screen
    /** A screen of its own in the list at the app's left, under the app's. A plugin's settings and setup belong in it (or in its tab): it adds nothing to SETUP. */
    addScreen(o: { id: string; title: string; icon?: IconShape }): Screen
    message(title: string, text: string): Promise<void>
    confirm(title: string, text: string, action: string): Promise<boolean>
    prompt(title: string, label: string, value?: string): Promise<string | null>
    toast(title: string, text?: string, tone?: Tone): void
    /**
     * A message among the selected vehicle's, after the plugin's name: in the Messages list, and on the HUD and spoken as one of the
     * vehicle's of that severity is ('warning' with none). Nothing is sent to the vehicle. With no vehicle it is a toast.
     */
    notify(text: string, severity?: Severity): void
    speak(text: string): void
  }
  /** What is on the maps of FLY and PLAN, in the terms of Cursor on Target (MapObject). */
  readonly map: {
    /** The objects of one group of the plugin's, in place of those it had; none takes the group away. */
    set(group: string, objects: readonly MapObject[], o?: MapOptions): void
    /** What TAK has sent, as it is now: nothing while it is neither received nor shared with (the Cursor on Target window). Permission: tak */
    tak(): Promise<MapObject[]>
    /** The person's points of interest (TP POI), as the maps show them, in the order of their list. */
    pois(): Promise<{ name: string; lat: number; lng: number }[]>
    /** The ground's height at each place, meters above sea level, from the app's elevation data (not the vehicle's); null where it has none. 500 places at most. */
    elevation(points: readonly LatLng[]): Promise<(number | null)[]>
  }
  readonly hud: {
    /** TP OnCustomPaint: called about ten times a second while the HUD is in view, on an empty picture its size that is laid over it. */
    onPaint(draw: (ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => void): Off
    /** What the HUD leaves out */
    hide(parts: readonly HudPart[]): void
    /** TP CustomEkfRenderer and CustomVibeRenderer: another word in the place of EKF or VIBE, and what pressing it does. undefined: the HUD's own. */
    setIcon(slot: 'ekf' | 'vibe', icon: { text: string; color: string; onPress?: () => void } | undefined): void
    /** A line of text the HUD draws itself at one of its edges, "label text". It is in the HUD's menu under Plugin Items, where it is ticked off. */
    addItem(o: { id: string; label: string; place?: HudPlace }): HudItem
  }
  readonly dashboard: {
    /** A value for the dashboard's tiles, in Add Tile under the plugin's name. `unit` is written after it as it is. */
    addValue(o: { id: string; label: string; unit?: string; decimals?: number }): DashboardValue
  }
  log(...what: unknown[]): void
}
