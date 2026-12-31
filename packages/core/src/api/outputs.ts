/** What the app sends on to others beside the vehicle links: mirrors, NMEA, Cursor on Target, the web server; and what it takes in for Follow Me and Moving Base. */
import { z } from 'zod'
import type { CotObject } from '../outputs/cot-objects.ts'
import { method } from '../rpc/index.ts'

const port = z.number().int().min(1).max(65535)
const host = z.string().trim().min(1)
/** Where an output goes or a GPS comes from. `tcplisten`: this computer is the server, for as many as connect; `local` only for programs on it. */
export const endpoint = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('serial'), path: z.string().min(1), baud: z.number().int().positive() }),
  z.object({ kind: z.literal('tcp'), host, port }),
  z.object({ kind: z.literal('tcplisten'), port, local: z.boolean().optional() }),
  z.object({ kind: z.literal('udp'), port }),
  z.object({ kind: z.literal('udpcl'), host, port }),
  /** one that the Android app has open (docs/adr/0016-android.md) */
  z.object({ kind: z.literal('native'), id: z.string(), label: z.string() }),
  /** `adapter`: the address of one, '' for the one the internet is on, '*' for all */
  z.object({ kind: z.literal('multicast'), group: z.ipv4(), port, adapter: z.string() }),
])
export type Endpoint = z.infer<typeof endpoint>

/** A link of the MAVLink Mirror as it is set up and kept; `write` lets the other end control the vehicle. */
export const mirrorSetup = z.object({ to: endpoint, write: z.boolean() })
export type MirrorSetup = z.infer<typeof mirrorSetup>

export interface MirrorLink {
  id: string
  to: Endpoint
  type: 'TCP' | 'UDP' | 'Serial'
  direction: 'Inbound' | 'Outbound' | ''
  address: string
  status: string
  tone: Tone
  write: boolean
  bytesOut: number
  bytesIn: number
}
export interface MirrorState { links: MirrorLink[]; log: string[] }
export type Tone = 'good' | 'caution' | 'bad' | 'off'

export const cotSettings = z.object({
  type: z.string(), details: z.boolean(), interval: z.number().min(1).max(3600),
  rows: z.array(z.object({ sysid: z.string(), uid: z.string(), takv: z.boolean().optional(), callsign: z.string().optional(), endpoint: z.string().optional(), vmf: z.string().optional() })),
})
const place = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
/** core/outputs/cot-objects.ts CotObject */
export const cotObject = z.object({
  uid: z.string().min(1).max(200), type: z.string().min(1).max(100), ...place.shape, hae: z.number().optional(), name: z.string().max(200).optional(), remarks: z.string().max(2000).optional(),
  course: z.number().optional(), speed: z.number().optional(), line: z.array(place).max(2000).optional(), polygon: z.array(place).max(2000).optional(), radius: z.number().positive().optional(),
  color: z.string().optional(), fill: z.string().optional(), opacity: z.number().min(0).max(1).optional(), width: z.number().positive().optional(), stale: z.number(),
})
const rate = z.number().min(0.01).max(50)
const height = z.number()
export const outputStart = z.discriminatedUnion('id', [
  /** `rate`: times a second */
  z.object({ id: z.literal('nmea'), to: endpoint, rate }),
  z.object({ id: z.literal('cot'), to: endpoint, settings: cotSettings }),
  z.object({ id: z.literal('microdrones'), to: endpoint }),
  z.object({ id: z.literal('proxy'), to: endpoint }),
  /** `height`: meters above home */
  z.object({ id: z.literal('followme'), from: endpoint, rate, height }),
  /** `rally`: the vehicle's first rally point goes along, `height` meters above the GPS */
  z.object({ id: z.literal('movingbase'), from: endpoint, rate, rally: z.boolean(), height }),
])
export type OutputStart = z.infer<typeof outputStart>
export type OutputId = OutputStart['id']
export interface OutputState {
  id: OutputId
  running: boolean
  status: string
  tone: Tone
  /** what was sent last, for a person to look at */
  last?: string
  gps?: { lat: number; lng: number; alt: number; satellites: number; hdop: number }
}
export interface WebState { running: boolean; status: string; tone: Tone; address: string; clients: number }
/** Pictures of the interface that somebody is watching through the web server */
export type WebImage = 'hud' | 'map' | 'both'

const point = z.object({ lat: z.number(), lng: z.number(), alt: z.number(), tag: z.string() })
export const outputsMethods = {
  /** Copies the selected vehicle's connection, now, or once there is one; after it is closed, the next one's. */
  'mirror.add': method(mirrorSetup).returns<void>(),
  /** The links that were kept from before, all of them: those of an earlier call that are no longer among them are stopped. One that can't be made is tried again. */
  'mirror.keep': method(z.object({ links: z.array(mirrorSetup).max(100) })).returns<void>(),
  'mirror.remove': method(z.object({ id: z.string() })).returns<void>(),
  'mirror.state': method(z.object({})).returns<MirrorState>(),
  'mirror.clearLog': method(z.object({})).returns<void>(),

  'output.start': method(outputStart).returns<void>(),
  /** Changes one that runs. */
  'output.set': method(z.object({ id: z.enum(['nmea', 'cot', 'followme', 'movingbase']), rate: rate.optional(), settings: cotSettings.optional(), height: height.optional(), rally: z.boolean().optional() })).returns<void>(),
  'output.stop': method(z.object({ id: z.enum(['nmea', 'cot', 'microdrones', 'proxy', 'followme', 'movingbase']) })).returns<void>(),
  'output.states': method(z.object({})).returns<OutputState[]>(),
  'output.adapters': method(z.object({})).returns<{ name: string; address: string }[]>(),
  /** What TAK has sent: to the group that is listened to, and back on the Cursor on Target output's own connection while that runs. */
  'cot.objects': method(z.object({})).returns<CotObject[]>(),
  /** Listens to what TAK's devices tell a multicast group of the local network, or with null no longer, without sending anything: their objects are among those of `cot.objects`. */
  'cot.listen': method(z.object({ to: z.object({ group: z.ipv4(), port }).nullable() })).returns<void>(),
  /** These, and no others, are sent to TAK with the vehicles while the Cursor on Target output runs; one that is left out is taken away there. `stale` is not read. */
  'cot.share': method(z.object({ objects: z.array(cotObject).max(2000) })).returns<void>(),

  /** `lan`: other computers may look, but never send. */
  'web.configure': method(z.object({ on: z.boolean(), port, lan: z.boolean(), dataDir: z.string() })).returns<WebState>(),
  'web.state': method(z.object({})).returns<WebState>(),
  'web.image': method(z.object({ which: z.enum(['hud', 'map', 'both']), jpeg: z.instanceof(Uint8Array) })).returns<void>(),
  /** The plan's points, for /wps.kml; altitudes above the sea. */
  'web.plan': method(z.object({ points: z.array(point) })).returns<void>(),
  /** What the geotag tool made: its KML, and the folder of its pictures. */
  'web.georef': method(z.object({ kml: z.string().optional(), folder: z.string().optional() })).returns<void>(),
} as const
export interface OutputsEvents {
  mirror: MirrorState
  output: OutputState
  /** every object TAK has sent that is not stale, as they change, twice a second at most */
  cot: CotObject[]
  web: WebState
  /** which pictures are wanted, about five a second */
  webImages: { wanted: WebImage[] }
}
