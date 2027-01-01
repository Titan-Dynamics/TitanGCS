/**
 * Whether this is a page in a web browser (apps/web), not a window of the desktop app. A browser has serial ports, WebSocket,
 * Bluetooth and USB, but no TCP or UDP, and can start no programs: what needs those is not offered there.
 * No imports: the 3D map's tile worker uses it too.
 */
const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent
export const inBrowser = /Mozilla/.test(agent) && !/Electron|jsdom/.test(agent)

/** The Android app is the page of a browser with native parts (apps/mobile), which set this before the interface starts. */
export const nativeLinks = (): boolean => (globalThis as { tgcsNative?: unknown }).tgcsNative !== undefined
/** What there is here. */
export const can = {
  /** UDP and TCP */
  get net(): boolean { return !inBrowser || nativeLinks() },
  /** the ports are the page's to ask for, from the browser's own list */
  get askPorts(): boolean { return inBrowser && !nativeLinks() },
  /** Safari and Firefox have no Web Serial, nor has any browser on an iPhone or iPad, or for a page that came by http */
  get serial(): boolean { return !inBrowser || nativeLinks() || 'serial' in navigator },
  get bluetooth(): boolean { return !inBrowser || 'bluetooth' in navigator },
  /** Android's web view has no voices */
  get speech(): boolean { return !inBrowser || 'speechSynthesis' in globalThis },
  /** serial ports for more than the vehicle's link: a GPS, an antenna tracker, another ground station, a board to flash */
  get ports(): boolean { return can.serial && !nativeLinks() },
  /** folders of this device, and files that are written while the app works: what the person picks in Android's web view is a copy */
  get folders(): boolean { return !inBrowser || (!nativeLinks() && 'showDirectoryPicker' in globalThis) },
  /** windows of their own: in the Android app one would take the app's place */
  get windows(): boolean { return !nativeLinks() },
}

/** Main answers `tile:` in the desktop app; in a browser public/sw.js of apps/web does. `z`, `x` and `y` may be a map's placeholders. */
export const tileUrl = (provider: string, z: number | string, x: number | string, y: number | string, browser = inBrowser): string =>
  `${browser ? `${location.origin}/tile/` : 'tile://'}${encodeURIComponent(provider)}/${z}/${x}/${y}`
