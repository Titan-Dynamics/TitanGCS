/** The outputs of one vehicle at a pace, and the GPS that it follows or that is shown as its base. One of each at a time; they go on when their window closes. */
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import type { Endpoint, OutputId, OutputStart, OutputState, outputsMethods, Tone } from '@tgcs/core/api/outputs.ts'
import type { FeatureFactory, HostContext } from '@tgcs/core/host/feature.ts'
import { LinkError, type Link, type Vehicle } from '@tgcs/core/link/index.ts'
import { positionTarget } from '@tgcs/core/link/commands.ts'
import { sendItem, writeMission } from '@tgcs/core/link/missions.ts'
import { MAV_CMD, MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { CotBook, CotReader, objectXml, removeXml, type CotObject } from '@tgcs/core/outputs/cot-objects.ts'
import { CotRound, cotXml, staleSeconds, type CotSettings, type CotVehicle } from '@tgcs/core/outputs/cot.ts'
import { undulation, type GeoidCoefficients } from '@tgcs/core/outputs/geoid.ts'
import { microdronesRound } from '@tgcs/core/outputs/microdrones.ts'
import { LineReader, nmeaRound, readGga, type Fix } from '@tgcs/core/outputs/nmea.ts'
import { sleep } from '@tgcs/core/util/time.ts'
import { adapters, Endless, hearMulticast, nameOf } from './endpoint.ts'
import { copyLink } from './mirror.ts'

let coefficients: Promise<GeoidCoefficients> | undefined
/** Meters of the EGM96 geoid above the ellipsoid */
export async function geoid(): Promise<(lat: number, lng: number) => number> {
  const c = await (coefficients ??= import('./data/egm96.json', { with: { type: 'json' } }).then(({ default: d }) => {
    const unpack = (s: string) => {
      const b = inflateRawSync(Buffer.from(s, 'base64'))
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))
    }
    return { cc: unpack(d.cc), cs: unpack(d.cs), hc: unpack(d.hc), hs: unpack(d.hs) }
  }))
  // it takes a few ms, and changes by centimeters in a kilometer
  let at = '', value = 0
  return (lat, lng) => {
    const key = `${lat.toFixed(2)} ${lng.toFixed(2)}`
    if (key !== at) [at, value] = [key, undulation(c, lat, lng)]
    return value
  }
}

interface Running {
  set?(o: { rate?: number | undefined; settings?: CotSettings | undefined; height?: number | undefined; rally?: boolean | undefined }): void
  /** the shared objects changed: `gone` are those that are no longer among them */
  share?(gone: readonly string[]): void
  state(): Omit<OutputState, 'id' | 'running'>
  stop(): Promise<void>
}
type Args<I extends OutputId> = Extract<OutputStart, { id: I }>
const period = (rate: number) => Math.min(4000, Math.max(20, 1000 / rate))

/** Calls `f` at a pace that can be changed. What goes wrong in it must not take the links down with it. */
function pace(ms: number, run: () => void): { set(ms: number): void; stop(): void } {
  const f = () => {
    try {
      run()
    } catch (e) { console.error('Output', e) }
  }
  let timer = setInterval(f, ms)
  return {
    set: (n) => {
      clearInterval(timer)
      timer = setInterval(f, n)
    },
    stop: () => { clearInterval(timer) },
  }
}

const sending = (end: Endless): { status: string; tone: Tone } => {
  const { text, tone } = end.status
  return { status: tone === 'good' ? `Sending to ${text}` : text, tone }
}

/** TP SerialOutputNMEA.cs */
async function nmea(ctx: HostContext, o: Args<'nmea'>, tell: () => void): Promise<Running> {
  const above = await geoid()
  const end = await Endless.open(o.to, tell)
  let round = 0, last = ''
  const clock = pace(period(o.rate), () => {
    const v = ctx.selected()?.[1]
    if (!v || !end.up) return
    const { HomeLocation: home } = v.state
    last = nmeaRound(v.state, new Date(), above(v.state.lat, v.state.lng), round++ % 20 === 0 ? home : undefined)
    end.write(last)
  })
  return {
    set: ({ rate }) => { if (rate) clock.set(period(rate)) },
    state: () => ({ ...sending(end), last }),
    stop: async () => {
      clock.stop()
      await end.close()
    },
  }
}

/** TP SerialOutputMD.cs */
async function microdrones(ctx: HostContext, o: Args<'microdrones'>, tell: () => void): Promise<Running> {
  const end = await Endless.open(o.to, tell)
  let counter = 0, last = ''
  const clock = pace(100, () => {
    const v = ctx.selected()?.[1]
    if (v && end.up) end.write((last = microdronesRound(v.state, counter++, Date.now())))
  })
  return {
    state: () => ({ ...sending(end), last }),
    stop: async () => {
      clock.stop()
      await end.close()
    },
  }
}

export const cotVehicles = (ctx: HostContext): CotVehicle[] => ctx.links().flatMap((link) => link.visibleVehicles.map((v) => ({
  connection: link.id, sysid: v.sysid, compid: v.compid, autopilot: v.apname, mavType: v.aptype, lat: v.state.lat, lng: v.state.lng, altMsl: v.state.altasl, groundspeed: v.state.groundspeed,
  course: v.state.groundcourse, horizontalAccuracy: v.state.gpsh_acc, verticalAccuracy: v.state.gpsv_acc, lastPacket: v.lastValidPacket, playback: link.playback,
})))

/** What goes between TAK and the app beside the vehicles: what TAK sent, and what the plugins share with it. */
interface Tak {
  book: CotBook
  shared: CotObject[]
  /** what the app sent itself, which a multicast group gives back */
  own: Set<string>
  /** the local network is listened to, whether the output runs or not */
  listening: boolean
  /** TAK was disconnected: nothing that comes is taken, not over the output's own connection either */
  muted: boolean
  changed(): void
}
/** As much of a round as is kept to be shown: some hundred events. */
const LAST_MOST = 64_000
/** ATAK's SA Multicast, where its devices are heard without anything set up. */
const TAK_GROUP = '239.2.3.1', TAK_PORT = 6969
/**
 * TP CotSender.cs: stopped, the tracks are sent as ended, and half a second later once more. Ours: what comes back on the same
 * connection is read (the objects of TAK, for the maps), and the objects the plugins share go out with the vehicles.
 */
async function cot(ctx: HostContext, o: Args<'cot'>, tell: () => void, tak: Tak): Promise<Running> {
  const above = await geoid()
  const end = await Endless.open(o.to, tell)
  const rounds = new CotRound(), reader = new CotReader()
  let settings: CotSettings = o.settings, sent = 0, last = '', fresh = true
  const own = tak.own
  const write = (text: string) => {
    // every event of the round that goes on now, for the window's feed
    last = `${fresh ? '' : last}${text}\n`.slice(-LAST_MOST)
    fresh = false
    end.write(`${text}\n`)
    sent++
  }
  const send = (events: ReturnType<CotRound['build']>) => {
    for (const e of events) {
      own.add(e.uid)
      write(cotXml(e))
    }
  }
  const share = () => {
    const now = Date.now()
    for (const s of tak.shared) {
      own.add(s.uid)
      write(objectXml({ ...s, stale: now + staleSeconds(settings.interval) * 1000 }, now))
    }
  }
  const round = () => {
    if (!end.up) return
    fresh = true
    send(rounds.build(cotVehicles(ctx), settings, Date.now(), above))
    share()
    tell()
  }
  const clock = pace(settings.interval * 1000, round)
  round()
  const off = end.transport.onState((s) => { if (s === 'open') queueMicrotask(round) })
  const offData = end.transport.onData((d) => {
    if (tak.muted) return
    const changes = reader.push(d, Date.now()).filter((c) => !own.has('remove' in c ? c.remove : c.object.uid))
    if (tak.book.apply(changes)) tak.changed()
  })
  return {
    set: ({ settings: s }) => {
      if (!s) return
      if (s.interval !== settings.interval) clock.set(s.interval * 1000)
      settings = s
    },
    share: (gone) => {
      if (!end.up) return
      for (const uid of gone) write(removeXml(uid, Date.now()))
      share()
    },
    state: () => {
      const { text, tone } = end.status
      return { status: tone === 'good' ? `Sending to ${text}, ${sent} messages sent` : text, tone, last }
    },
    stop: async () => {
      clock.stop()
      off()
      offData()
      // what the network tells stays while it is listened to
      if (!tak.listening && tak.book.clear()) tak.changed()
      const endings = end.up ? rounds.expireAll(Date.now()) : []
      send(endings)
      if (end.up) for (const s of tak.shared) write(removeXml(s.uid, Date.now()))
      if (endings.length) {
        await sleep(500)
        send(endings)
        // a UDP socket that is closed right away drops what it was given last
        await sleep(50)
      } else if (end.up && tak.shared.length) await sleep(50)
      await end.close()
    },
  }
}

/** TP SerialSupportProxy.cs: the link, for somebody who helps from elsewhere, and who may control the vehicle. */
async function proxy(ctx: HostContext, o: Args<'proxy'>, tell: () => void, over: () => void): Promise<Running> {
  const link = ctx.selected()?.[0]
  if (!link?.isOpen) throw new LinkError('Connect a vehicle first')
  const end = await Endless.open(o.to, tell)
  const off = copyLink(link, end, true)
  const offClosed = link.onClosed(over)
  return {
    state: () => {
      const { text, tone } = end.status
      return { status: tone === 'good' ? 'Sharing the link' : text, tone }
    },
    stop: async () => {
      off()
      offClosed()
      await end.close()
    },
  }
}

/** Positions from a GPS that sends NMEA. What it says is kept in a file of the log folder, as TP does. */
export class GpsSource {
  readonly end: Endless
  fix: (Fix & { time: number }) | undefined
  #why = ''
  #heard = 0
  readonly #log: WriteStream | undefined
  readonly #since = Date.now()
  onLine?: (line: string, used: boolean) => void

  static async open(from: Endpoint, tell: () => void, log?: string): Promise<GpsSource> {
    return new GpsSource(await Endless.open(from, tell), log)
  }
  constructor(end: Endless, log?: string) {
    this.end = end
    if (log) {
      mkdirSync(join(log, '..'), { recursive: true })
      this.#log = createWriteStream(log, { flags: 'a' }).on('error', (e) => { console.warn('GPS log', e) })
    }
    const lines = new LineReader()
    end.transport.onData((d) => {
      this.#log?.write(d)
      for (const line of lines.push(d)) {
        const { fix, ...rest } = readGga(line)
        this.onLine?.(line, fix !== undefined)
        if (fix) this.fix = { ...fix, time: Date.now() }
        else if ('why' in rest && rest.why !== 'not GGA') this.#why = rest.why === 'no fix' ? 'Waiting for the GPS to have a position' : 'The GPS’s sentences are damaged: check the baud rate'
        this.#heard = Date.now()
      }
    })
  }
  /** The position, unless it is older than 5 s */
  get now(): Fix | undefined {
    return this.fix && Date.now() - this.fix.time < 5000 ? this.fix : undefined
  }
  /** Why there is none. */
  get problem(): { status: string; tone: Tone } {
    const { text, tone } = this.end.status
    if (tone !== 'good') return { status: text, tone }
    const now = Date.now()
    if (now - Math.max(this.#heard, this.#since) > 5000) return { status: `Nothing comes from the GPS on ${nameOf(this.end.to)}`, tone: 'bad' }
    return { status: this.#why || 'Waiting for the GPS to have a position', tone: 'caution' }
  }
  get shown(): OutputState['gps'] {
    const f = this.now
    return f && { lat: f.lat, lng: f.lng, alt: f.alt, satellites: f.satellites, hdop: f.hdop }
  }
  async close(): Promise<void> {
    await this.end.close()
    this.#log?.end()
  }
}
const logFile = (ctx: HostContext, name: string) => {
  const dir = ctx.logDir()
  return dir === undefined ? undefined : join(dir, name)
}
const fixText = (f: Fix) => `${f.satellites} satellites, HDOP ${f.hdop}`
/** The vehicle that was selected when it started: a change of selection must not send another one flying. */
function chosen(ctx: HostContext): [Link, Vehicle] {
  const at = ctx.selected()
  if (!at?.[0].isOpen) throw new LinkError('Connect a vehicle first')
  if (at[0].playback) throw new LinkError('This is a log that is played, not a vehicle')
  if (at[0].readOnly) throw new LinkError('This connection is read only')
  return at
}

/** TP FollowMe.cs. It only ever says where to; the pilot puts the vehicle in Guided. */
async function followMe(ctx: HostContext, o: Args<'followme'>, tell: () => void, over: () => void): Promise<Running> {
  const [link, v] = chosen(ctx)
  const gps = await GpsSource.open(o.from, tell, logFile(ctx, 'followmeraw.txt'))
  let { height } = o, busy = false, problem = ''
  const guided = () => v.state.mode.toUpperCase() === 'GUIDED'
  const clock = pace(period(o.rate), () => {
    const to = gps.now
    // TP sends nothing for an altitude of 0
    if (!to || busy || !guided() || height === 0 || !link.isOpen) return
    const at = { lat: to.lat, lng: to.lng, alt: height, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT }
    if (v.firmware !== 'ArduPlane') return positionTarget(link, v, { ...at, position: true })
    busy = true
    sendItem(link, v, { command: MAV_CMD.WAYPOINT, p1: 0, p2: 0, p3: 0, p4: 0, ...at }, 2)
      .then((r) => { problem = r === 0 ? '' : 'The vehicle refused the position' }, (e: unknown) => { problem = e instanceof Error ? e.message : String(e) })
      .finally(() => { busy = false })
  })
  const offClosed = link.onClosed(over)
  return {
    set: ({ rate, height: h }) => {
      if (rate) clock.set(period(rate))
      if (h !== undefined) height = h
    },
    state: () => {
      const fix = gps.now
      if (!fix) return gps.problem
      const g = { gps: gps.shown! }
      if (!guided()) return { status: 'The vehicle follows once it is in Guided', tone: 'caution', ...g }
      if (height === 0) return { status: 'Set a height that is not 0', tone: 'bad', ...g }
      return problem ? { status: problem, tone: 'bad', ...g } : { status: `Following, ${fixText(fix)}`, tone: 'good', ...g }
    },
    stop: async () => {
      clock.stop()
      offClosed()
      await gps.close()
    },
  }
}

/** TP MovingBase.cs: the base on the map, and the first rally point taken along with it. */
async function movingBase(ctx: HostContext, o: Args<'movingbase'>, tell: () => void): Promise<Running> {
  const at = o.rally ? chosen(ctx) : undefined
  const gps = await GpsSource.open(o.from, tell, logFile(ctx, 'MovingBase.txt'))
  let { rally, height } = o, target = at, busy = false, problem = ''
  const clock = pace(period(o.rate), () => {
    const f = gps.now, v = ctx.selected()?.[1]
    if (f && v) v.state.Base = { lat: f.lat, lng: f.lng, alt: f.alt }
  })
  const rallies = setInterval(() => {
    const f = gps.now
    if (!rally || !f || busy || !target?.[0].isOpen) return
    busy = true
    const [link, v] = target
    // a rally point's altitude is above home, as Default Alt is
    const item = { command: MAV_CMD.RALLY_POINT, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT, p1: 0, p2: 0, p3: 0, p4: 0, lat: f.lat, lng: f.lng, alt: Math.round(height) }
    writeMission(link, v, 2, [item]).then(() => { problem = '' }, (e: unknown) => { problem = `The rally point was not moved: ${e instanceof Error ? e.message : String(e)}` }).finally(() => {
      busy = false
      tell()
    })
  }, 5000)
  return {
    set: (s) => {
      if (s.rate) clock.set(period(s.rate))
      if (s.height !== undefined) height = s.height
      if (s.rally !== undefined) {
        if (s.rally && !rally) target = chosen(ctx)
        rally = s.rally
        problem = ''
      }
    },
    state: () => {
      const fix = gps.now
      if (!fix) return gps.problem
      return problem ? { status: problem, tone: 'bad', gps: gps.shown! } : { status: `On the map, ${fixText(fix)}`, tone: 'good', gps: gps.shown! }
    },
    stop: async () => {
      clock.stop()
      clearInterval(rallies)
      for (const [, v] of ctx.links().flatMap((l) => l.visibleVehicles.map((x) => [l, x] as const))) v.state.Base = { lat: 0, lng: 0, alt: 0 }
      await gps.close()
    },
  }
}

const idle: Record<OutputId, string> = { nmea: 'Not sending', cot: 'Not sending', microdrones: 'Not sending', proxy: 'Not sharing', followme: 'Not following', movingbase: 'Not showing' }

export const streams: FeatureFactory<Pick<typeof outputsMethods, 'output.start' | 'output.set' | 'output.stop' | 'output.states' | 'output.adapters' | 'cot.objects' | 'cot.share' | 'cot.listen'>> = (ctx) => {
  let dirty = false
  const tak: Tak = { book: new CotBook(), shared: [], own: new Set(), listening: false, muted: false, changed: () => { dirty = true } }
  const running = new Map<OutputId, Running>()
  let deaf: (() => void) | undefined
  /** who was heard while TAK is only looked for, and when last */
  const heard = new Map<string, number>()
  let told = 0
  let heardAt = ''
  const listen = (on: boolean, probe = false, group = TAK_GROUP, port = TAK_PORT) => {
    tak.muted = !on
    const ear = on || probe
    if (!on && tak.book.clear()) tak.changed()
    if (on) heard.clear()
    const at = `${group}:${port}`
    if (ear === (deaf !== undefined) && (!ear || at === heardAt)) return void (tak.listening = on)
    heardAt = at
    tak.listening = on
    deaf?.()
    deaf = undefined
    if (!ear) return void heard.clear()
    const reader = new CotReader()
    deaf = hearMulticast(group, port, (d) => {
      const now = Date.now(), changes = reader.push(d, now).filter((c) => !tak.own.has('remove' in c ? c.remove : c.object.uid))
      if (!tak.listening) { for (const c of changes) if ('object' in c && c.object.type.startsWith('a-')) heard.set(c.object.uid, now) } else if (tak.book.apply(changes)) tak.changed()
    })
  }
  const starting = new Set<OutputId>()
  const state = (id: OutputId): OutputState => {
    const r = running.get(id)
    return r ? { id, running: true, ...r.state() } : { id, running: false, status: idle[id], tone: 'off' }
  }
  const tell = (id: OutputId) => { ctx.emit('output', state(id)) }
  const stop = async (id: OutputId) => {
    const r = running.get(id)
    if (!r) return
    running.delete(id)
    tell(id)
    await r.stop()
  }
  const timer = setInterval(() => {
    for (const id of running.keys()) tell(id)
    if (tak.book.prune(Date.now()) || dirty) ctx.emit('cot', tak.book.list())
    for (const [uid, at] of heard) if (Date.now() - at > 60_000) heard.delete(uid)
    if (heard.size !== told) ctx.emit('cotHeard', told = heard.size)
    dirty = false
  }, 500)
  return {
    handlers: {
      'output.start': async (o) => {
        if (running.has(o.id) || starting.has(o.id)) throw new LinkError('It is running already')
        starting.add(o.id)
        const changed = () => { if (running.has(o.id)) tell(o.id) }, over = () => void stop(o.id)
        try {
          const r = await (o.id === 'nmea' ? nmea(ctx, o, changed) : o.id === 'cot' ? cot(ctx, o, changed, tak) : o.id === 'microdrones' ? microdrones(ctx, o, changed)
            : o.id === 'proxy' ? proxy(ctx, o, changed, over) : o.id === 'followme' ? followMe(ctx, o, changed, over) : movingBase(ctx, o, changed))
          running.set(o.id, r)
        } catch (e) {
          throw e instanceof LinkError ? e : new LinkError(e instanceof Error ? e.message : String(e))
        } finally {
          starting.delete(o.id)
        }
        tell(o.id)
      },
      'output.set': ({ id, ...o }) => { running.get(id)?.set?.(o) },
      'output.stop': ({ id }) => stop(id),
      'output.states': () => (Object.keys(idle) as OutputId[]).map(state),
      'output.adapters': () => adapters(),
      'cot.objects': () => tak.book.list(),
      'cot.listen': ({ on, probe, group, port }) => { listen(on, probe === true, group, port) },
      'cot.share': ({ objects }) => {
        const gone = tak.shared.map((s) => s.uid).filter((uid) => !objects.some((x) => x.uid === uid))
        tak.shared = objects
        running.get('cot')?.share?.(gone)
      },
    },
    stop: async () => {
      clearInterval(timer)
      listen(false)
      await Promise.all([...running.keys()].map(stop))
    },
  }
}
