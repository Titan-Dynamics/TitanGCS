/** TP MissionPlannerTests/Controls: Map3DTerrainTests.cs (VehicleTrackerTests, CloudFieldTests), TailsitterFrameTests.cs, VehiclePositionTests.cs; and what TP has no tests for. */
import { describe, expect, it } from 'vitest'
import { between, expectedFrame, fromEuler, pitchedUp, SETTLE_MS, TailsitterFrame, toEuler, type Expect } from '../../src/map3d/attitude.ts'
import { CLOUD_LAYERS, CLOUD_SEED, CLOUD_TEXTURE, cloudBase, cloudCover, cloudCoverages, cloudTexture, DEFAULT_DENSITY, MAX_DENSITY } from '../../src/map3d/clouds.ts'
import { WorldFrame } from '../../src/map3d/frame.ts'
import { glbModel, MODEL_NAMES, modelFor, OWN, parseStl, PRIMARY, SECONDARY, flatNormals, stlModel } from '../../src/map3d/model.ts'
import { FRESH_MS, HIGH_LATENCY_FRESH_MS, positionKnown } from '../../src/map3d/place.ts'
import { VehicleTracker, type Fix } from '../../src/map3d/tracker.ts'
import { pure, trafficColor } from '../../src/map3d/traffic.ts'
import { MAV_TYPE } from '../../src/mavlink/generated/enums.ts'
import { newpos } from '../../src/mission/geodesy.ts'

const still = { x: 0, y: 0, z: 0 }
const here = { lat: 40, lng: -105, alt: 1700 }
const frameAt = (lat = 40, lng = -105) => {
  const f = new WorldFrame()
  f.update(lat, lng)
  return f
}
const fix = (o: Partial<Fix> = {}): Fix => ({ position: here, time: 0, velocity: still, roll: 0, pitch: 0, yaw: 0, navBearing: 0, gpsHeading: 0, targetBearing: 0, turn: 0, armed: true, ...o })

describe('VehicleTracker', () => {
  const gap = (armed: boolean, meters: number) => {
    const f = frameAt()
    const t = new VehicleTracker()
    t.update(f, fix({ armed }), 1600, true, 0)
    const next = { ...newpos(here, 0, meters), alt: 1700 }
    t.update(f, fix({ armed, position: next, time: 16 }), 1600, true, 16)
    const p = f.toLocal(next.lat, next.lng)
    return Math.hypot(t.x - p.x, t.y - p.y)
  }
  it('disarmed goes straight to its fix', () => expect(gap(false, 50)).toBeLessThan(0.01))
  it('armed a short move is eased', () => expect(gap(true, 50)).toBeGreaterThan(1))
  it('armed a jump of over a hundred meters is jumped to', () => expect(gap(true, 500)).toBeLessThan(0.01))
  it('stands where it is told to on the ground, and never under it', () => {
    const at = (alt: number, smooth: boolean) => {
      const t = new VehicleTracker()
      t.update(frameAt(), fix({ armed: false, position: { ...here, alt } }), 1700.03, smooth, 0)
      return t.z
    }
    for (const smooth of [true, false]) expect([at(1690, smooth), at(1700, smooth), at(1705, smooth)]).toEqual([1700.03, 1700.03, 1705])
  })
  it('goes over to a new bearing, course and turn as it does to a new heading, and not at once', () => {
    const f = frameAt(), t = new VehicleTracker(), all = () => [t.yaw, t.navBearing, t.targetBearing, t.gpsHeading, t.turn]
    const to = (deg: number) => fix({ yaw: deg, navBearing: deg, targetBearing: deg, gpsHeading: deg, turn: deg })
    t.update(f, to(10), 1600, true, 0)
    expect(all()).toEqual([10, 10, 10, 10, 10])
    t.update(f, to(50), 1600, true, 16)
    for (const v of all()) expect(v).toBeLessThan(40)
    for (let now = 32; now < 4000; now += 16) t.update(f, to(50), 1600, true, now)
    for (const v of all()) expect(Math.abs(v - 50)).toBeLessThan(1)
    // with the movement's smoothing off, as they arrive
    t.update(f, to(80), 1600, false, 4000)
    expect(all()).toEqual([80, 80, 80, 80, 80])
  })
  it('takes a place that steps aside for no speed, and goes there without swinging past it', () => {
    const f = frameAt(), t = new VehicleTracker(), seen: number[] = []
    for (let now = 0; now < 8000; now += 16) {
      const time = Math.floor(now / 200) * 200
      t.update(f, fix({ time, velocity: { x: 20, y: 0, z: 0 }, position: { ...newpos(here, 0, time / 50), alt: time < 3000 ? 1700 : 1740 } }), 1600, true, now)
      seen.push(t.z)
    }
    expect(Math.max(...seen)).toBeLessThan(1745)
    expect(Math.abs(seen.at(-1)! - 1740)).toBeLessThan(1.5)
  })
  it('moves on by its velocity between two fixes, and not for long after the last', () => {
    const f = frameAt()
    const t = new VehicleTracker()
    const moving = fix({ velocity: { x: 20, y: 0, z: 0 } })
    const at = (now: number) => {
      t.reset()
      t.update(f, moving, 1600, true, now)
      return t.y
    }
    expect(at(100) - at(0)).toBeCloseTo(2, 1)
    expect(at(61_000)).toBeCloseTo(at(60_000), 3)
  })
})

describe('TailsitterFrame', () => {
  const reported = (airframe: number, hover: boolean, angle = 90) => (hover ? airframe - angle : airframe)
  it('Euler angles round trip and pitching up ninety puts the nose up', () => {
    const e = toEuler(fromEuler(20, -35, 140))
    expect([e.roll, e.pitch, e.yaw].map((v) => +v.toFixed(9))).toEqual([20, -35, 140])
    const m = pitchedUp(fromEuler(0, 0, 0), 90)
    expect([m[0], m[3], m[6]].map((v) => Math.round(v! * 1e9) / 1e9 + 0)).toEqual([0, 0, -1])
    expect(between(m, fromEuler(0, 0, 0))).toBeCloseTo(90, 6)
  })
  it('first takes the frame its state says', () => {
    const f = new TailsitterFrame()
    for (const [e, hover] of [['hover', true], ['wing', false], ['either', false]] as const) {
      f.clear()
      f.update(e, 90, 0, 0, 0, 0)
      expect(f.hover).toBe(hover)
    }
  })
  it('the hover frame is found where the transition into hover ends', () => {
    for (const angle of [90, 93.5]) {
      const f = new TailsitterFrame()
      for (let a = 0; a <= 90; a += 5) {
        f.update(a === 0 ? 'wing' : 'hover', angle, 0, reported(a, a > 50, angle), 0, a * 20)
        expect([a, f.hover]).toEqual([a, a > 50])
      }
    }
  })
  it('the wing frame is found where the transition out of hover ends', () => {
    const f = new TailsitterFrame()
    for (let a = 90; a >= 0; a -= 5) {
      f.update(a === 90 ? 'hover' : 'wing', 90, 3, reported(a, a >= 50), 250, (90 - a) * 20)
      expect([a, f.hover]).toEqual([a, a >= 50])
    }
  })
  it('a change is found before the mode shows it', () => {
    const f = new TailsitterFrame()
    f.update('wing', 90, 0, 88, 40, 0)
    expect(f.hover).toBe(false)
    f.update('wing', 90, 0, -2, 40, 100)
    expect(f.hover).toBe(true)
    f.update('hover', 90, 0, -2, 40, 900)
    expect(f.hover).toBe(true)
  })
  it('maneuvers are not taken for a change', () => {
    let seed = 3
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const limit = (v: number) => Math.max(-45, Math.min(45, v))
    for (const e of ['hover', 'either'] as const) {
      const f = new TailsitterFrame()
      let roll = 0, pitch = 0, yaw = 0
      f.update('hover', 90, 0, 0, 0, 0)
      for (let i = 1; i <= 2000; i++) {
        roll = limit(roll + (random() - 0.5) * 30)
        pitch = limit(pitch + (random() - 0.5) * 30)
        yaw = (yaw + (random() - 0.5) * 30 + 360) % 360
        f.update(e, 90, roll, pitch, yaw, i * 100)
        expect(f.hover).toBe(true)
      }
    }
  })
  it('the state is taken when no change is seen in time', () => {
    const f = new TailsitterFrame()
    f.update('wing', 90, 0, 0, 0, 0)
    expect(f.update('hover', 90, 0, 0, 0, 1000)).toBe(0)
    expect(f.update('hover', 90, 0, 0, 0, 900 + SETTLE_MS)).toBe(0)
    expect(f.hover).toBe(false)
    expect(f.update('hover', 92, 0, 0, 0, 1000 + SETTLE_MS)).toBe(92)
    expect(f.hover).toBe(true)
  })
  it('a mode that flies both never settles', () => {
    const f = new TailsitterFrame()
    f.update('wing', 90, 0, 0, 0, 0)
    for (let i = 1; i < 60; i++) expect(f.update('either', 90, 0, 0, 0, i * 1000)).toBe(0)
    expect(f.hover).toBe(false)
  })
  it('its VTOL state decides, else its mode', () => {
    expect([expectedFrame(18), expectedFrame(10), expectedFrame(5), expectedFrame(5, 3), expectedFrame(18, 4), expectedFrame(18, 0)]).toEqual(['hover', 'either', 'wing', 'hover', 'wing', 'hover'])
  })
})

describe('TailsitterModel', () => {
  function flying() {
    const f = frameAt()
    const t = new VehicleTracker()
    let now = 0
    return {
      t, go: (roll: number, pitch: number, yaw: number, smooth: boolean, expect?: Expect, step = 16) =>
        t.update(f, fix({ roll, pitch, yaw, time: now }), 1600, smooth, (now += step), expect && { expect, hoverAngle: 90 }),
      model: () => pitchedUp(fromEuler(t.model.roll, t.model.pitch, t.model.yaw), t.model.noseUp),
    }
  }
  const airframe = (roll: number, pitch: number, yaw: number, up = 0) => pitchedUp(fromEuler(roll, pitch, yaw), up)
  it('anything else is drawn as reported', () => {
    const { t, go } = flying()
    go(10, 20, 30, false)
    expect(t.model.noseUp).toBe(0)
    expect([t.model.roll, t.model.pitch, t.model.yaw].map((v) => +v.toFixed(4))).toEqual([10, 20, 30])
  })
  it('hovering the model is nose up', () => {
    for (const smooth of [false, true]) {
      const { go, model } = flying()
      go(5, -3, 120, smooth, 'hover')
      expect(between(model(), airframe(5, -3, 120, 90))).toBeLessThan(0.01)
    }
  })
  it('the model turns with the airframe through the change of frame', () => {
    const { go, model } = flying()
    go(0, 0, 45, false, 'wing')
    for (let a = 5; a <= 90; a += 5) {
      go(0, a <= 50 ? a : a - 90, 45, false, 'hover')
      expect(between(model(), airframe(0, a, 45))).toBeLessThan(0.01)
    }
  })
  it('smoothed the model holds still through the change of frame', () => {
    const { go, model } = flying()
    for (let i = 0; i < 20; i++) {
      go(0, i < 10 ? 88 : -2, 40, true, i < 10 ? 'wing' : 'hover')
      expect(between(model(), airframe(0, 88, 40))).toBeLessThan(0.5)
    }
  })
  it('smoothed past the frame limit the model eases on without a jump', () => {
    const { go, model } = flying()
    go(0, 0, 0, true, 'wing')
    const before = model()
    go(0, 70, 0, true, 'wing')
    const gap = between(before, airframe(0, 70, 0))
    expect(between(before, model())).toBeLessThan(gap)
    expect(between(model(), airframe(0, 70, 0))).toBeLessThan(gap)
  })
  it('on its tail on the wing roll and yaw hold still', () => {
    const { go, model } = flying()
    for (let i = 0; i < 40; i++) {
      go(i % 2 ? 40 : 0, 89, i % 2 ? 70 : 30, true, 'wing')
      expect(between(model(), airframe(0, 89, 30))).toBeLessThan(2)
    }
  })
  it('known late as a tailsitter the model turns nose up over time', () => {
    const { t, go } = flying()
    go(0, 0, 0, true)
    go(0, 0, 0, true, 'hover')
    expect(t.model.noseUp).toBeLessThan(30)
    for (let i = 0; i < 150; i++) go(0, 0, 0, true, 'hover', 20)
    expect(Math.abs(t.model.noseUp - 90)).toBeLessThan(0.5)
  })
})

describe('VehiclePosition', () => {
  const now = 1_000_000_000
  const at = (ago: number, lat = 514000000, lng = -9000000, fixType?: number) => ({ time: now - ago * 1000, lat, lng, ...(fixType !== undefined && { fix: fixType }) })
  it('nothing said is no position', () => expect(positionKnown(now)).toBe(false))
  it('an estimate away from zero is a position', () => {
    expect([at(1), at(1, 0, 0), at(1, 0x7fffffff, 0x7fffffff)].map((e) => positionKnown(now, e))).toEqual([true, false, false])
  })
  it('a GPS counts only with a fix', () => {
    expect(positionKnown(now, at(1, 0, 0), at(1, undefined, undefined, 1))).toBe(false)
    expect(positionKnown(now, at(1, 0, 0), at(1, undefined, undefined, 2))).toBe(true)
    expect(positionKnown(now, undefined, at(1, undefined, undefined, 3))).toBe(true)
  })
  it('an old report is no position', () => {
    expect(positionKnown(now, at(60), at(60, undefined, undefined, 3))).toBe(false)
    expect(positionKnown(now, at(FRESH_MS / 1000 - 1))).toBe(true)
  })
  it('a high latency report lasts longer', () => {
    expect([at(60), at(HIGH_LATENCY_FRESH_MS / 1000 + 1), at(1, 0, 0)].map((h) => positionKnown(now, undefined, undefined, h))).toEqual([true, false, false])
  })
})

describe('CloudField', () => {
  it('the lowest layer clears the vehicle and the ground', () => {
    expect([cloudBase(100, 150), cloudBase(100, 3000)]).toEqual([1600, 4000])
    CLOUD_LAYERS.forEach((l, i) => i && expect(l.height).toBeGreaterThan(CLOUD_LAYERS[i - 1]!.height))
  })
  it('the texture tiles without a seam and has clouds and gaps', () => {
    const n = 128
    const d = cloudTexture(n, 7)
    expect(Math.min(...d)).toBeCloseTo(0, 6)
    expect(Math.max(...d)).toBeCloseTo(1, 6)
    let inside = 0, across = 0
    for (let y = 0; y < n; y++) {
      for (let x = 1; x < n; x++) inside = Math.max(inside, Math.abs(d[y * n + x]! - d[y * n + x - 1]!))
      across = Math.max(across, Math.abs(d[y * n]! - d[y * n + n - 1]!), Math.abs(d[y]! - d[(n - 1) * n + y]!))
    }
    expect(across).toBeLessThanOrEqual(inside * 1.2)
    const mean = d.reduce((a, b) => a + b, 0) / d.length
    expect(Math.sqrt(d.reduce((a, v) => a + (v - mean) ** 2, 0) / d.length)).toBeGreaterThan(0.1)
    const cloudy = d.filter((v) => v > CLOUD_LAYERS[0]!.coverage).length / d.length
    expect(cloudy > 0.15 && cloudy < 0.85).toBe(true)
  })
  it('density scales the share of sky each layer covers', () => {
    const n = CLOUD_TEXTURE
    const d = cloudTexture(n, CLOUD_SEED)
    const at = (density: number) => cloudCoverages(d, n, density)
    CLOUD_LAYERS.forEach((l, i) => {
      const full = cloudCover(l, d, n, l.coverage)
      expect(Math.abs(at(MAX_DENSITY)[i]! - l.coverage)).toBeLessThan(0.002)
      expect(Math.abs(cloudCover(l, d, n, at(DEFAULT_DENSITY)[i]!) - (full * DEFAULT_DENSITY) / MAX_DENSITY)).toBeLessThan(full * 0.01)
      expect(Math.abs(cloudCover(l, d, n, at(40)[i]!) - full * 0.4)).toBeLessThan(full * 0.01)
      expect(cloudCover(l, d, n, at(0)[i]!)).toBeCloseTo(0, 6)
    })
  })
})

describe('aircraft', () => {
  it('goes by distance from red to green, gray on the ground', () => {
    expect([1000, 5000, 7500, 10_000, 15_000, 20_000, 40_000].map((d) => trafficColor(d, false))).toEqual([[1, 0, 0], [1, 0, 0], [1, 0.5, 0], [1, 1, 0], [0.5, 1, 0], [0, 1, 0], [0, 1, 0]])
    expect(trafficColor(1000, true)).toEqual([0.7, 0.7, 0.7])
    // a theme's own
    const own = { near: [1, 0, 0.5], middle: [0, 0, 1], far: [0, 1, 1], ground: [0, 0, 0] } as const
    expect([5000, 7500, 10_000, 15_000, 30_000].map((d) => trafficColor(d, false, own))).toEqual([[1, 0, 0.5], [0.5, 0, 0.75], [0, 0, 1], [0, 0.5, 1], [0, 1, 1]])
    expect(trafficColor(1000, true, own)).toEqual([0, 0, 0])
    // as pure as it can be, between two as well
    expect([pure([0.875, 0.75, 0]), pure([1, 0, 0.2]), pure([0.5, 0.5, 0.5])]).toEqual([[1, 0.75 / 0.875, 0], [1, 0, 0.2], [0.5, 0.5, 0.5]])
  })
})

describe('models', () => {
  const text = 'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid'
  it('each type has its own, each multirotor too, a quadplane by Q_ENABLE too', () => {
    const T = MAV_TYPE
    const of = (types: readonly number[]) => types.map((t) => modelFor(t, false))
    expect(of([T.FIXED_WING, T.VTOL_TILTROTOR, T.VTOL_TAILSITTER_QUADROTOR, T.HELICOPTER, T.GROUND_ROVER, T.SURFACE_BOAT, T.SUBMARINE, T.AIRSHIP, T.GENERIC]))
      .toEqual(['plane', 'quadplane', 'quadplane', 'helicopter', 'rover', 'boat', 'sub', 'plane', 'plane'])
    expect(of([T.QUADROTOR, T.HEXAROTOR, T.OCTOROTOR, T.TRICOPTER, T.COAXIAL, T.DODECAROTOR])).toEqual(['quadrotor', 'hexarotor', 'octorotor', 'tricopter', 'coaxial', 'dodecarotor'])
    // the multirotors there is no model of
    expect(of([T.DECAROTOR, T.GENERIC_MULTIROTOR])).toEqual(['copter', 'copter'])
    expect(modelFor(T.FIXED_WING, true)).toBe('quadplane')
    expect(modelFor(T.QUADROTOR, true)).toBe('quadrotor')
    // every one there is, is had by a type
    expect(new Set(Object.values(T).map((t) => modelFor(t, false)))).toEqual(new Set(MODEL_NAMES))
  })
  it('a GLB model in the map\'s axes, in millimeters: the nose along +y, right +x, up +z; its parts by their color', () => {
    // a triangle in each: glTF has the nose to +z, x to the left and +y up, in meters
    const mesh = (material: string, position: number[], color = material === 'secondary' ? [0, 0, 0] : [1, 1, 1]) => ({ material, color, position: Float32Array.from(position), index: Uint32Array.from([0, 1, 2]) })
    const m = glbModel([
      mesh('primary', [0, 0, 1, -0.5, 0, 0, 0, 0.25, 0]),
      mesh('secondary', [0.5, 0, 0, 0, 0, -1, 0, 0.1, 0]),
      mesh('disc', [0, 0.3, 0, 1, 0.3, 0, 0, 0.3, 1]),
    ])
    expect([...m.points].map((v) => v + 0)).toEqual([0, 1000, 0, 500, 0, 0, 0, 0, 250, -500, 0, 0, 0, -1000, 0, 0, 0, 100])
    expect([...m.parts]).toEqual([PRIMARY, PRIMARY, PRIMARY, SECONDARY, SECONDARY, SECONDARY])
    expect([...m.discs].map((v) => v + 0)).toEqual([0, 0, 300, -1000, 0, 300, 0, 1000, 300])
    // turned, not mirrored: a face that was seen from outside still is
    const up = glbModel([mesh('primary', [0, 0, 0, -1, 0, 0, 0, 0, 1])])
    expect([...flatNormals(up.points).subarray(0, 3)].map((v) => v + 0)).toEqual([0, 0, 1])
    // white and black alone are the app's to change: a logo and a lens near to them keep what they have
    const kept = glbModel([mesh('titan', [0, 0, 0, 1, 0, 0, 0, 1, 0], [0.854992608, 0.854992608, 0.854992608]), mesh('lens', [0, 0, 0, 1, 0, 0, 0, 1, 0], [0.005605392, 0.005605392, 0.005605392])])
    expect([...kept.parts]).toEqual(Array(6).fill(OWN))
    expect([...kept.colors]).toEqual([...Array(9).fill(0xee), ...Array(9).fill(0x11)])
    // a corner that is not there
    expect(() => glbModel([{ material: 'primary', color: [1, 1, 1], position: new Float32Array(9), index: Uint32Array.from([0, 1, 5]) }])).toThrow('not there')
  })
  it('reads text and binary STL alike, turned by -90° about the vertical, all of it in the first color', () => {
    const t = parseStl(new TextEncoder().encode(text))
    expect([...t].map((v) => v + 0)).toEqual([0, 0, 0, 0, -10, 0, 10, 0, 0])
    const b = new DataView(new ArrayBuffer(134))
    b.setUint32(80, 1, true)
    ;[0, 0, 1, 0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((v, i) => b.setFloat32(84 + i * 4, v, true))
    expect(parseStl(new Uint8Array(b.buffer))).toEqual(t)
    expect([...flatNormals(t).subarray(0, 3)].map((v) => v + 0)).toEqual([0, 0, 1])
    const own = stlModel(new TextEncoder().encode(text))
    expect([[...own.parts], own.discs.length]).toEqual([[PRIMARY, PRIMARY, PRIMARY], 0])
  })
  it('is lit the way its corners face where the file says, turned as they are, and face by face where it does not', () => {
    const face = { material: 'primary', color: [1, 1, 1], position: Float32Array.from([0, 0, 0, -1, 0, 0, 0, 0, 1]), index: Uint32Array.from([0, 1, 2]) }
    // glTF's left, up and ahead
    expect([...glbModel([{ ...face, normal: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]) }]).normals].map((v) => v + 0)).toEqual([-1, 0, 0, 0, 0, 1, 0, 1, 0])
    expect([...glbModel([face]).normals].map((v) => v + 0)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1])
  })
  it('says what is wrong with another file', () => {
    expect(() => parseStl(new TextEncoder().encode('hello'))).toThrow('This is not an STL file')
    expect(() => parseStl(new TextEncoder().encode(text.replace('10 0 0', 'x 0 0')))).toThrow('not numbers')
  })
})
