/** The services behind packages/core/src/api/services.ts. They need Node and nothing of Electron. */
import { servicesMethods, type ElevationModel, type ServicesEvents } from '@tgcs/core/api/services.ts'
import { serve, type Handlers, type Port, type Server } from '@tgcs/core/rpc/index.ts'
import { within } from '@tgcs/core/util/time.ts'
import { basename, join } from 'node:path'
import { Elevation } from './elevation/elevation.ts'
import { sight, terrainGrid } from './elevation/grid.ts'
import type { readHeights } from './elevation/mapzen.ts'
import { firmwareHandlers } from './firmware/index.ts'
import type { Hardware } from './firmware/ports.ts'
import { geocode } from './geocode.ts'
import type { GeoFile } from './geotiff.ts'
import { listTlogs, sortLogs } from './logs/logs.ts'
import { logService } from './logs/service.ts'
import { geotagHandlers } from './geotag/index.ts'
import { sshLogsHandlers } from './ssh-logs/ssh-logs.ts'
import { sshHandlers } from './ssh-logs/ssh-shell.ts'
import { pluginHandlers } from './plugins/plugins.ts'
import { writeDat } from './terrain/dat.ts'
import { ParamFiles } from './params/params.ts'
import { HOME, MODELS, Sitl } from './sitl/sitl.ts'
import { Storage } from './storage.ts'
import { OfflineMaps } from './tiles/offline.ts'
import { TileService } from './tiles/tiles.ts'
import { Video } from './video/index.ts'

export { parseSystemId } from './logs/logs.ts'

export interface ServicesPlatform {
  dataDir: string
  logDir: string
  /** the most memory the ground's heights are kept in, in bytes */
  gridMemory?: number
  /** unpacks a height tile elsewhere than on this thread */
  readHeights?: typeof readHeights
  /** the app's resources folder, for the simulators in its sitl/ */
  resourcesDir?: string | undefined
  /** serial ports and USB; replaced in tests */
  hardware?: Hardware | undefined
  fetch?: typeof fetch
}

export class ServicesHost {
  readonly #windows = new Set<Server<ServicesEvents>>()
  readonly #stopping = new AbortController()
  readonly #tiles: TileService
  readonly #sitl: Sitl
  readonly #logs: ReturnType<typeof logService>
  readonly #video: Video
  readonly #handlers: Handlers<typeof servicesMethods>

  constructor(platform: ServicesPlatform) {
    const fetch = platform.fetch ?? globalThis.fetch
    const { dataDir, logDir, resourcesDir } = platform
    const tiles = (this.#tiles = new TileService(join(dataDir, 'tiles'), fetch, this.#stopping.signal))
    const offline = new OfflineMaps(tiles.cache, join(dataDir, 'offlinemaps.json'), (areas) => this.#emit('offlineAreas', areas))
    const elevation = new Elevation(join(dataDir, 'srtm'), fetch, this.#stopping.signal, {
      tile: async (z, x, y) => (await tiles.tile('Terrarium', z, x, y))?.data ?? null, ...(platform.gridMemory && { memory: platform.gridMemory }), ...(platform.readHeights && { read: platform.readHeights }),
    })
    tiles.imagery = async () => (await elevation.geotiffs()).files
    const extra = { folders: [] as string[], imagery: '' }
    const sitl = (this.#sitl = new Sitl(join(dataDir, 'sitl'), fetch, (lat, lng) => homeAltitude(elevation, lat, lng), (s) => this.#emit('sitl', s),
      resourcesDir && join(resourcesDir, 'sitl')))
    const paramFiles = new ParamFiles(join(dataDir, 'params'), fetch, this.#stopping.signal, (vehicles) => this.#emit('paramDocs', { vehicles }))

    this.#video = new Video({ dataDir, logDir, fetch, emit: (e, d) => this.#emit(e, d) })
    const storage = new Storage({ dataDir, logDir, busy: () => this.#video.writing })
    const logs = (this.#logs = logService({ dataDir, logDir, fetch, signal: this.#stopping.signal, offline: () => tiles.settings.offline }))

    type Download = { name: string; provider: string; area: { west: number; south: number; east: number; north: number }; minZoom: number; maxZoom: number }
    const download = async (p: Download, ctx: { signal: AbortSignal; progress: (g: { percent: number; text: string }) => void }) => {
      const r = await tiles.prefetch(p.provider, p.area, p.minZoom, p.maxZoom, ctx.signal, ctx.progress)
      // the zooms it finished are on the list, even when it was stopped
      const area = r.lastZoom !== null && r.fetched > 0 ? await offline.record(p.name, p.provider, p.area, p.minZoom, r.lastZoom) : null
      return { fetched: r.fetched, failed: r.failed, cancelled: r.cancelled, area }
    }

    this.#handlers = {
      ...pluginHandlers(dataDir, logDir, fetch, (e) => { this.#emit('pluginSocket', e) }),
      ...firmwareHandlers({ dataDir, fetch, offline: () => tiles.settings.offline, emit: (e, d) => this.#emit(e, d), hardware: platform.hardware }),
      'services.configure': (s) => {
        tiles.configure(s)
        // TP's CacheOnly stops SRTM downloads too
        elevation.cacheOnly = tiles.cacheOnly
        if (s.elevation && s.elevation !== elevation.source) {
          elevation.source = s.elevation
          this.#emit('elevation', s.elevation)
        }
        if (s.elevationFolders || s.imageryFolder !== undefined) {
          if (s.elevationFolders) extra.folders = s.elevationFolders
          if (s.imageryFolder !== undefined) extra.imagery = s.imageryFolder
          elevation.folders = [...extra.folders, ...(extra.imagery ? [extra.imagery] : [])]
          tiles.hasImagery = extra.imagery !== ''
        }
        sitl.offline = tiles.settings.offline
        paramFiles.offline = tiles.settings.offline
        if (s.sitlDir !== undefined) sitl.ownDir = s.sitlDir || undefined
      },
      'tiles.providers': () => tiles.list(),
      'tiles.status': () => tiles.status,
      'tiles.prefetch': async (p, ctx) => {
        // TP TilePrefetcherMenu's name
        const name = `Area ${((p.area.north + p.area.south) / 2).toFixed(4)}, ${((p.area.west + p.area.east) / 2).toFixed(4)}`
        const { fetched, failed } = await download({ ...p, name }, ctx)
        return { fetched, failed }
      },
      'tiles.estimate': (p) => tiles.estimate(p.provider, p.area, p.minZoom, p.maxZoom),
      'tiles.cacheSize': async () => {
        const all = await tiles.cache.sizes()
        return { bytes: all.reduce((n, r) => n + r.bytes, 0), tiles: all.reduce((n, r) => n + r.tiles, 0) }
      },
      'tiles.cacheList': () => tiles.cache.sizes(),
      'tiles.cacheClear': async (p, ctx) => ({
        removed: await tiles.cache.removeOlderThan(p.provider, p.olderThanDays, (n) => {
          if (n % 200 === 0) ctx.progress({ percent: -1, text: `Removed ${n} tiles` })
        }, ctx.signal),
      }),
      'tiles.importFolder': (p, ctx) => tiles.importFolder(p.folder, ctx.signal, ctx.progress),
      'elevation.models': async () => ({ folder: join(dataDir, 'srtm'), files: (await elevation.geotiffs()).files.map(model) }),
      'elevation.scan': async (_p, ctx) => {
        const { files, skipped } = await elevation.rescan(ctx.signal, (done, file) => ctx.progress({ percent: -1, text: `${done}: ${basename(file)}` }))
        return { files: files.map(model), skipped }
      },
      'elevation.missing': (p) => elevation.missing(p.area),
      'elevation.grid': (p, ctx) => terrainGrid(elevation, p.area, p.columns, p.rows, ctx.signal, p.coarse),
      'elevation.sight': (p, ctx) => sight(elevation, p, ctx.signal),
      'tiles.wmsLayers': (p) => tiles.wmsLayers(p.url),
      'tiles.wmtsLayers': (p) => tiles.wmtsLayers(p.url),
      'offline.areas': () => offline.areas(),
      'offline.download': download,
      'offline.stats': (p) => offline.stats(p.id),
      'offline.preview': (p) => offline.preview(p.id, p.maxTilesPerSide),
      'offline.rename': (p) => offline.rename(p.id, p.name),
      'offline.remove': (p, ctx) => offline.remove(p.id, p.tiles, ctx.signal, ctx.progress).finally(() => tiles.refresh()),
      'offline.export': (p, ctx) => offline.export(p.ids, p.file, ctx.signal, ctx.progress),
      'offline.inspect': (p) => offline.inspect(p.file),
      'offline.import': (p, ctx) => offline.import(p.file, p.overwrite, ctx.signal, ctx.progress).finally(() => tiles.refresh()),
      'paramDocs.get': (p) => paramFiles.get(p.firmware, p.version),
      'paramDocs.refresh': (_p, ctx) => paramFiles.refresh(ctx.signal, ctx.progress),
      'elevation.at': (p) => elevation.at(p.points),
      'terrain.makeDat': (p, ctx) => writeDat(join(dataDir, 'TerrainData'), p.lat, p.lon, p.spacing, (points) => elevation.at(points, 'SRTM'), ctx.signal, ctx.progress),
      'geocode.search': (p, ctx) => {
        if (tiles.settings.offline) throw new Error('The app is set to work offline')
        return geocode(fetch, p.query, ctx.signal)
      },
      'storage.size': (p, ctx) => storage.size(p.kind, ctx.signal),
      'storage.clear': (p, ctx) => storage.clear(p.kind, p.keep, ctx.signal, ctx.progress).finally(() => tiles.refresh()),
      ...logs.handlers,
      ...this.#video.handlers,
      ...geotagHandlers({ elevation }),
      ...sshLogsHandlers(logDir),
      ...sshHandlers(),
      'logs.tlogs': () => listTlogs(logDir),
      'logs.sort': ({ folder, ...p }, ctx) => sortLogs(folder ?? logDir, { ...p, signal: ctx.signal, progress: ctx.progress }),
      'sitl.status': () => sitl.status(),
      'sitl.start': (p, ctx) => sitl.start(p, ctx.signal, ctx.progress),
      'sitl.startSwarm': (p, ctx) => sitl.startSwarm(p, ctx.signal, ctx.progress),
      'sitl.options': () => ({ models: MODELS, home: HOME }),
      'sitl.homeAltitude': (p) => homeAltitude(elevation, p.lat, p.lng),
      'sitl.stop': () => sitl.stop(),
      'sitl.camera': ({ instance, ...changes }) => sitl.camera(instance).set(changes),
      'sitl.cameraFeed': (p, ctx) => sitl.camera(p.instance).feed(ctx.closed ? AbortSignal.any([ctx.signal, ctx.closed]) : ctx.signal, ctx.progress),
      'sitl.cameraPicture': (p) => sitl.camera(p.instance).picture(p.picture),
      'sitl.cameraFailed': (p) => sitl.camera(p.instance).failed(p.error),
    }
  }

  #emit<K extends keyof ServicesEvents>(event: K, data: ServicesEvents[K]): void {
    for (const w of this.#windows) w.emit(event, data)
  }

  /** Serves one window. They share the cache, the simulator and the settings. */
  attach(port: Port): () => void {
    const server = serve<typeof servicesMethods, ServicesEvents>(port, servicesMethods, this.#handlers)
    this.#windows.add(server)
    return () => {
      this.#windows.delete(server)
      server.close()
    }
  }

  /** One provider's tile; null when there is none. Throws when its service can't be reached. */
  tile(provider: string, z: number, x: number, y: number): Promise<{ data: Uint8Array; contentType: string } | null> {
    return this.#tiles.tile(provider, z, x, y)
  }

  async stop(): Promise<void> {
    this.#stopping.abort(new Error('The services are stopping'))
    this.#logs.stop()
    await this.#video.close()
    await this.#sitl.stop()
    for (const w of this.#windows) w.close()
    this.#windows.clear()
  }
}

const model = (f: GeoFile): ElevationModel =>
  ({ path: f.path, name: basename(f.path), kind: f.kind, width: f.width, height: f.height, bits: f.bits, projection: f.projection, area: f.area })

/** TP SITL.HomeAltitudeAsync: ten seconds for the cell to arrive, then 10 m. */
async function homeAltitude(elevation: Elevation, lat: number, lng: number): Promise<number> {
  const alt = await within(elevation.altitude(lat, lng).catch(() => null), 10_000, null)
  return alt?.alt ?? 10
}
