/**
 * Copies a vehicle's connection to other programs, as many as wanted. TP Controls/SerialOutputPass.cs, MAVLinkInterface.cs
 * ProcessMirrorStream. Ours: one stays until it is stopped, and goes on with the next vehicle that connects.
 */
import type { Endpoint, MirrorLink, MirrorSetup, MirrorState, outputsMethods } from '@tgcs/core/api/outputs.ts'
import type { FeatureFactory } from '@tgcs/core/host/feature.ts'
import { LinkError, type Link } from '@tgcs/core/link/index.ts'
import { timeOfDay } from '@tgcs/core/util/time.ts'
import { Endless, nameOf, TcpHost } from './endpoint.ts'

const LOG = 200
/** What an end is for a person: TP's columns */
const describe = (to: Endpoint): Pick<MirrorLink, 'type' | 'direction'> =>
  to.kind === 'serial' ? { type: 'Serial', direction: '' } : { type: to.kind.startsWith('tcp') ? 'TCP' : 'UDP', direction: to.kind === 'tcplisten' || to.kind === 'udp' ? 'Inbound' : 'Outbound' }

/** Feeds an end with everything a link receives; what comes back goes to the vehicle if it may. The returned function ends it. */
export function copyLink(link: Link, end: Endless, write: boolean): () => void {
  const offs = [link.onRaw((b) => { end.write(b) })]
  if (write) offs.push(end.transport.onData((d) => { link.sendRaw(d) }))
  return () => { for (const off of offs) off() }
}

interface Mirror {
  id: string
  to: Endpoint
  write: boolean
  /** by `mirror.keep`, which alone may take it away again by leaving it out */
  kept: boolean
  /** while it copies a link: the end is opened with that link's vehicle, and closed with the link */
  on?: { link: Link; end: Endless; off: () => void }
  opening: boolean
  /** why it could not be made */
  problem: string
  /** when it is tried again */
  next: number
}
const AGAIN = 5000

export const mirror: FeatureFactory<Pick<typeof outputsMethods, 'mirror.add' | 'mirror.keep' | 'mirror.remove' | 'mirror.state' | 'mirror.clearLog'>> = (ctx) => {
  const mirrors = new Map<string, Mirror>()
  let log: string[] = [], next = 1
  const statusOf = ({ to, on, opening, problem }: Mirror): Pick<MirrorLink, 'status' | 'tone' | 'bytesIn' | 'bytesOut'> => {
    if (!on) return { ...(problem ? { status: problem, tone: 'bad' } : opening ? { status: 'Connecting', tone: 'caution' } : { status: 'Waiting for the vehicle', tone: 'off' }), bytesIn: 0, bytesOut: 0 }
    const { end } = on, s = end.state, waits = describe(to).direction === 'Inbound'
    // UDP to an address has no connection to be in: whether anything listens there isn't known
    const status = typeof s === 'object' ? s.error : s === 'closed' ? 'Closed' : s === 'open' ? (to.kind === 'serial' ? 'Open' : to.kind === 'udpcl' ? 'Sending' : 'Connected') : waits ? 'Waiting' : 'Connecting'
    return { status, tone: end.status.tone, bytesIn: end.transport.stats.bytesIn, bytesOut: end.transport.stats.bytesOut }
  }
  const state = (): MirrorState => ({
    log,
    links: [...mirrors.values()].map((m) => ({ id: m.id, to: m.to, ...describe(m.to), address: nameOf(m.to), write: m.write, ...statusOf(m) })),
  })
  const tell = () => { ctx.emit('mirror', state()) }
  const say = (text: string) => {
    log = [...log, `[${timeOfDay(Date.now())}] ${text}`].slice(-LOG)
    tell()
  }
  /** Takes it off its link. The end is closed, so that a port is free while nothing is copied. */
  const release = async (m: Mirror, why = '') => {
    const { on } = m
    delete m.on
    on?.off()
    say(`Stopped ${describe(m.to).type} connection to ${nameOf(m.to)}${why}`)
    await on?.end.close()
  }
  const remove = async (m: Mirror) => {
    if (mirrors.delete(m.id)) await release(m)
  }
  const gone = (m: Mirror) => {
    // a way out that a window has open (docs/adr/0016-android.md) is there for this link alone
    if (m.to.kind === 'native') mirrors.delete(m.id)
    void release(m, ', as the vehicle’s connection was closed')
  }
  const READ_ONLY = 'This connection is read only, so nobody can control the vehicle through it'
  /** Copies a link. It stays with that one until it is closed, whichever vehicle is selected meanwhile. */
  const start = async (m: Mirror, link: Link): Promise<void> => {
    const { to, write } = m, { type } = describe(to), name = nameOf(to)
    m.opening = true
    try {
      if (write && link.readOnly) throw new LinkError(READ_ONLY)
      let before = ''
      // it says how it is before it is there
      const opened: { end?: Endless } = {}
      const end = opened.end = await Endless.open(to, () => {
        const now = opened.end?.state, s = typeof now === 'object' ? now.error : now
        if (s === undefined || s === before) return
        before = s
        if (s === 'open' && to.kind !== 'tcplisten') say(`${type} connection to ${name} is up`)
        else if (s !== 'open' && s !== 'opening' && s !== 'closed') say(s)
        else tell()
      })
      // it was stopped, the vehicle left, or a device took control, while it opened
      if (!link.isOpen || mirrors.get(m.id) !== m || (write && ctx.control.device !== undefined)) return void await end.close()
      if (end.transport instanceof TcpHost) end.transport.onClient = (a) => { say(`TCP client connected from ${a}`) }
      m.on = { link, end, off: copyLink(link, end, write) }
      m.problem = ''
      say(to.kind === 'tcplisten' ? `TCP listener started on port ${to.port}` : to.kind === 'udp' ? `UDP listener started on port ${to.port}`
        : to.kind === 'serial' ? `Serial port ${to.path}@${to.baud} opened` : `${type} connection established to ${name}`)
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e), same = m.problem === why
      m.problem = why
      if (!same) say(`Failed to create connection: ${why}`)
      throw new LinkError(why)
    } finally {
      m.opening = false
    }
  }
  /** Starts those that wait, once there is a vehicle. A log that is played is copied only where that was asked for. */
  const look = () => {
    const link = ctx.selected()?.[0], now = Date.now()
    for (const m of mirrors.values()) {
      if (m.on && !m.on.link.isOpen) gone(m)
      if (m.on || m.opening) continue
      if (!link?.isOpen || link.playback) m.problem = ''
      // one that controls does not come in beside a device that has control
      else if (now >= m.next && !(m.write && ctx.control.device !== undefined)) {
        m.next = now + AGAIN
        start(m, link).catch(() => undefined)
      }
    }
  }
  ctx.onLink((link) => () => { for (const m of mirrors.values()) if (m.on?.link === link) gone(m) })
  const timer = setInterval(() => {
    if (!mirrors.size) return
    look()
    tell()
  }, 1000)
  const make = (to: Endpoint, write: boolean, kept: boolean): Mirror => {
    const m: Mirror = { id: String(next++), to, write, kept, opening: false, problem: '', next: 0 }
    mirrors.set(m.id, m)
    return m
  }
  const at = (to: Endpoint) => [...mirrors.values()].find((m) => nameOf(m.to) === nameOf(to))

  return {
    handlers: {
      'mirror.add': async ({ to, write }) => {
        const link = ctx.selected()?.[0]
        if (!link?.isOpen && to.kind === 'native') throw new LinkError('Connect a vehicle first')
        if (at(to)) throw new LinkError(`There is a link to ${nameOf(to)} already`)
        if (write && link?.isOpen && link.readOnly) throw new LinkError(READ_ONLY)
        const m = make(to, write, false)
        if (!link?.isOpen) return tell()
        try {
          await start(m, link)
        } catch (e) {
          mirrors.delete(m.id)
          tell()
          throw e
        }
      },
      'mirror.keep': async ({ links }) => {
        const same = (m: Mirror, l: MirrorSetup) => m.write === l.write && JSON.stringify(m.to) === JSON.stringify(l.to)
        for (const m of [...mirrors.values()]) if (m.kept && !links.some((l) => same(m, l))) await remove(m)
        for (const l of links) {
          const m = at(l.to)
          if (!m) make(l.to, l.write, true)
          else if (same(m, l)) m.kept = true
        }
        look()
        tell()
      },
      'mirror.remove': async ({ id }) => {
        const m = mirrors.get(id)
        if (m) await remove(m)
      },
      'mirror.state': () => state(),
      'mirror.clearLog': () => {
        log = []
        tell()
      },
    },
    stop: async () => {
      clearInterval(timer)
      const all = [...mirrors.values()]
      mirrors.clear()
      await Promise.all(all.map(({ on }) => {
        on?.off()
        return on?.end.close()
      }))
    },
  }
}
