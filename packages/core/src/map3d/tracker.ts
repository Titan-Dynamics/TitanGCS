/** The vehicle's pose between telemetry updates. TP Scene/VehicleTracker.cs and SimpleKalmanFilter.cs. */
import { project, type LatLngAlt } from '../mission/geodesy.ts'
import { fromEuler, pitchedUp, TailsitterFrame, toEuler, type Expect } from './attitude.ts'
import type { WorldFrame } from './frame.ts'
import { wrap180, wrap360 } from '../util/math.ts'

/** Position and velocity, with less gain the closer the prediction was. */
export class Kalman {
  #x = 0
  #v = 0
  #p = [1, 0, 0, 1]
  #last: number | undefined
  readonly #q: number
  readonly #r: number
  /** A lower q is smoother; a higher r trusts what is measured less. */
  constructor(q: number, r: number) {
    this.#q = q
    this.#r = r
  }
  get value(): number {
    return this.#x
  }
  reset(value: number): void {
    this.#x = value
    this.#v = 0
    this.#p = [1, 0, 0, 1]
    this.#last = undefined
  }
  /** Moves the estimate and keeps its rate and certainty. */
  shift(by: number): void {
    this.#x += by
  }
  /** `now` in ms */
  update(measured: number, now: number): number {
    const dt = this.#last === undefined ? 0.033 : Math.max(0.001, Math.min(0.5, (now - this.#last) / 1000))
    this.#last = now
    const [p00, p01, p10, p11] = this.#p as [number, number, number, number]
    const x = this.#x + this.#v * dt
    const a = p00 + dt * (p10 + p01) + dt * dt * p11 + this.#q * dt
    const b = p01 + dt * p11
    const c = p10 + dt * p11
    const d = p11 + this.#q * 3 * dt
    const off = measured - x
    const trust = Math.abs(off) < 1 ? 0.3 + 0.7 * Math.abs(off) : 1
    const k0 = (a / (a + this.#r)) * trust
    const k1 = (c / (a + this.#r)) * trust
    this.#x = x + k0 * off
    this.#v = Math.max(-500, Math.min(500, this.#v + k1 * off))
    this.#p = [(1 - k0) * a, (1 - k0) * b, c - k1 * a, d - k1 * b]
    return this.#x
  }
  /** Degrees, the short way round. Returns 0 to 360. */
  updateAngle(measured: number, now: number): number {
    return wrap360(this.update(this.#x + wrap180(measured - this.#x), now))
  }
}

/** What a vehicle reports */
export interface Fix {
  /** altitude above whatever `lowest` is above too */
  position: LatLngAlt
  /** when, in the clock `update` is given */
  time: number
  /** m/s north, east, down */
  velocity: { x: number; y: number; z: number }
  roll: number
  pitch: number
  yaw: number
  navBearing: number
  /** the course over the ground */
  gpsHeading: number
  targetBearing: number
  /** the turn it is in: degrees in the next 100 m, right more than 0 */
  turn: number
  armed: boolean
}
/** How fast what is drawn goes over to where the vehicle is taken to be, in 1/s: slower is smoother, and further off in a turn. */
const PULL = 2.5
/** How much of what a fix says anew is taken, with half a second between two: of the place, the speed, the turn, and of how much faster it moves than it says. */
const TAKEN = { place: 0.5, speed: 0.6, turn: 0.3, more: 0.03 }, EACH = 0.5
/** how far off a fix may be, in meters, to say more of its speed than of its place */
const LEARNS = 2
/** how long a turn is carried on past a fix, in seconds */
const TURNS = 1
/** how long a way its speed is measured over, in ms, to tell whether the one it says is right */
const MEASURED = 400
/** and how long it has to be wrong before the measured one is taken, in seconds: a place that steps aside once is no speed */
const WRONG = 1

/**
 * Where a vehicle is along one axis, in meters: carried on from fix to fix by its speed and its turn, which are evened out over
 * the fixes, and drawn on its way there with no step in its speed. So the way it is drawn along has no corners, whatever the
 * fixes are like: seldom, a little to and fro, or of another speed than they say.
 */
class Way {
  #place = 0
  #speed = 0
  #turn = 0
  /** it moves this much faster than it says */
  #more = 0
  #rate = 0
  /** where it is drawn */
  value = 0
  /** Goes straight there, `since` seconds after the fix. */
  reset(place: number, speed: number, since: number): void {
    this.#place = place
    this.#speed = this.#rate = speed
    this.#turn = this.#more = 0
    this.value = place + speed * since
  }
  /** `after`: seconds since the last one */
  fix(place: number, speed: number, after: number): void {
    const part = after / EACH, slow = Math.min(1, part * part)
    this.#place += this.#speed * after + (this.#turn * after * after) / 2
    this.#speed += this.#turn * after
    const off = place - this.#place
    // by a little at a time: a step is no speed
    this.#more += (TAKEN.more * slow * Math.max(-LEARNS, Math.min(LEARNS, off))) / after
    const faster = speed + this.#more - this.#speed
    this.#place += (1 - (1 - TAKEN.place) ** part) * off
    this.#speed += (1 - (1 - TAKEN.speed) ** part) * faster
    this.#turn += (TAKEN.turn * slow * faster) / after
  }
  /** `since`: seconds since the fix; `dt`: since it was drawn last */
  update(since: number, dt: number): void {
    const s = Math.min(since, CARRY / 1000), t = Math.min(s, TURNS)
    const place = this.#place + this.#speed * s + this.#turn * (t * t / 2 + t * (s - t)), rate = since < CARRY / 1000 ? this.#speed + this.#turn * t : 0
    // a spring that is damped just enough not to go past it, about a place that moves
    const off = this.value - (place - rate * dt), k = (this.#rate - rate + PULL * off) * dt, left = Math.exp(-PULL * dt)
    this.value = place + (off + k) * left
    this.#rate = rate + (this.#rate - rate - PULL * k) * left
  }
}

/** For a vehicle that is one. `hoverAngle`: 90 and Q_TRIM_PITCH */
export interface Tailsitter { expect: Expect; hoverAngle: number }

/** Longest a fix is carried on by its velocity, in ms: with the link lost the vehicle must not fly on. */
const CARRY = 2000
/** A fix this far from where the vehicle is drawn is jumped to. */
const JUMP = 100
/** The airframe's pitch in the model's frame: past it the frame moves on by 90°, as near straight up roll and yaw can't be told apart. */
const FRAME_LIMIT = 60
const NOSE_UP_EASE = 0.3

/**
 * Carries the fixes along by their velocity (Way), and filters the angles. The position is in UTM, so that moving the scene's
 * origin doesn't make the vehicle slide.
 */
export class VehicleTracker {
  readonly #east = new Way()
  readonly #north = new Way()
  readonly #altitude = new Way()
  /** the last fixes, as far back as its speed is measured over; the newest last */
  #fixes: { time: number; at: readonly [number, number, number] }[] = []
  #drawn = 0
  /** for how long the speed it says has been wrong, in seconds */
  #wrong = 0
  readonly #roll = new Kalman(0.015, 2)
  readonly #pitch = new Kalman(0.015, 2)
  readonly #yaw = new Kalman(0.015, 2.5)
  readonly #navBearing = new Kalman(0.015, 2)
  readonly #gpsHeading = new Kalman(0.015, 2)
  readonly #targetBearing = new Kalman(0.015, 2)
  readonly #turn = new Kalman(0.015, 2)
  readonly #modelRoll = new Kalman(0.015, 2)
  readonly #modelPitch = new Kalman(0.015, 2)
  readonly #modelYaw = new Kalman(0.015, 2.5)
  readonly #tailsitter = new TailsitterFrame()
  #started = false
  #zoneVersion = -1
  #modelStarted = false
  #drawnAsReported = false
  #modelFrame = 0
  #noseUp = 0
  #lastModel = 0

  /** in the scene; z above what the fixes' altitude is above */
  x = 0
  y = 0
  z = 0
  /** as reported, so in the hover frame for a tailsitter that hovers */
  roll = 0
  pitch = 0
  yaw = 0
  navBearing = 0
  gpsHeading = 0
  targetBearing = 0
  turn = 0
  /** The model's: it is turned `noseUp` about its wings, then by these. Different from the above for a tailsitter only. */
  model = { roll: 0, pitch: 0, yaw: 0, noseUp: 0 }

  /** The next fix is gone straight to. */
  reset(): void {
    this.#started = this.#modelStarted = this.#drawnAsReported = false
  }

  /**
   * With `smooth` off it is as it last arrived. Disarmed the position isn't eased either, so that a first fix, or the GPS
   * settling, doesn't send the view gliding across the map. `lowest`: the altitude it stands at on the ground under it, which it
   * is never drawn below.
   */
  update(frame: WorldFrame, fix: Fix, lowest: number, smooth: boolean, now: number, tailsitter?: Tailsitter): void {
    const { roll, pitch, yaw } = fix
    if (!smooth) {
      Object.assign(this, frame.toLocal(fix.position.lat, fix.position.lng), { roll, pitch, yaw, navBearing: fix.navBearing, gpsHeading: fix.gpsHeading, targetBearing: fix.targetBearing, turn: fix.turn })
      this.z = Math.max(fix.position.alt, lowest)
      this.#started = false
      return this.#updateModel(fix, false, now, tailsitter)
    }
    const since = Math.max(0, now - fix.time) / 1000, ways = [this.#east, this.#north, this.#altitude]
    const on = (seconds: number) => {
      const at = project(fix.position, fix.velocity, seconds), local = frame.toLocal(at.lat, at.lng)
      return [local.x + frame.originE, local.y + frame.originN, at.alt] as const
    }
    const at = on(0), first = !this.#started || frame.zoneVersion !== this.#zoneVersion
    if (first) {
      this.#roll.reset(roll)
      this.#pitch.reset(pitch)
      this.#yaw.reset(yaw)
      this.#navBearing.reset(fix.navBearing)
      this.#gpsHeading.reset(fix.gpsHeading)
      this.#targetBearing.reset(fix.targetBearing)
      this.#turn.reset(fix.turn)
      this.#started = true
      this.#zoneVersion = frame.zoneVersion
    }
    const last = first ? undefined : this.#fixes.at(-1), after = last ? (fix.time - last.time) / 1000 : 0
    if (!last || !fix.armed || after > CARRY / 1000 || after < 0 || Math.hypot(at[0] - this.#east.value, at[1] - this.#north.value) > JUMP) {
      const next = on(1), s = Math.min(since, CARRY / 1000)
      ways.forEach((w, i) => { w.reset(at[i]!, next[i]! - at[i]!, s) })
      this.#fixes = [{ time: fix.time, at }]
    } else {
      if (after > 0) {
        const next = on(1), old = this.#fixes[0]!, seconds = (fix.time - old.time) / 1000
        const says = at.map((v, i) => next[i]! - v), moved = at.map((v, i) => (v - old.at[i]!) / seconds)
        // it says no speed, or a log is played faster than it was flown
        this.#wrong = seconds >= MEASURED / 1000 && Math.hypot(...moved.map((v, i) => v - says[i]!)) > 2 + Math.hypot(...says) / 2 ? this.#wrong + after : 0
        ways.forEach((w, i) => { w.fix(at[i]!, (this.#wrong > WRONG ? moved : says)[i]!, after) })
        this.#fixes.push({ time: fix.time, at })
        while (fix.time - this.#fixes[1]!.time >= MEASURED) this.#fixes.shift()
      }
      for (const w of ways) w.update(since, Math.max(0, now - this.#drawn) / 1000)
    }
    this.#drawn = now
    this.x = this.#east.value - frame.originE
    this.y = this.#north.value - frame.originN
    // on the ground the altitude often reads below it
    this.z = Math.max(this.#altitude.value, lowest)
    this.roll = this.#roll.updateAngle(roll, now)
    this.pitch = this.#pitch.updateAngle(pitch, now)
    this.yaw = this.#yaw.updateAngle(yaw, now)
    this.navBearing = this.#navBearing.updateAngle(fix.navBearing, now)
    this.gpsHeading = this.#gpsHeading.updateAngle(fix.gpsHeading, now)
    this.targetBearing = this.#targetBearing.updateAngle(fix.targetBearing, now)
    this.turn = this.#turn.update(fix.turn, now)
    this.#updateModel(fix, true, now, tailsitter)
  }

  /**
   * A tailsitter's airframe is smoothed as Euler angles in a frame turned #modelFrame nose up from it, which moves on by 90°
   * when its pitch in it gets too steep. The model is drawn turned back by noseUp, which eases to #modelFrame: when the
   * airframe is taken to have turned without the attitude showing it, the model turns there.
   */
  #updateModel({ roll, pitch, yaw }: Fix, smooth: boolean, now: number, tailsitter?: Tailsitter): void {
    if (!tailsitter) {
      this.#tailsitter.clear()
      this.#modelStarted = false
      this.#drawnAsReported = true
      this.model = { roll: this.roll, pitch: this.pitch, yaw: this.yaw, noseUp: 0 }
      return
    }
    const turned = this.#tailsitter.update(tailsitter.expect, tailsitter.hoverAngle, roll, pitch, yaw, now)
    // the airframe is the report turned this far nose up
    const reported = this.#tailsitter.hover ? tailsitter.hoverAngle : 0
    if (!smooth) {
      this.model = { roll, pitch, yaw, noseUp: reported }
      this.#modelStarted = this.#drawnAsReported = false
      return
    }
    const read = () => toEuler(pitchedUp(fromEuler(roll, pitch, yaw), reported - this.#modelFrame))
    let at
    if (!this.#modelStarted) {
      this.#modelFrame = reported
      at = read()
      if (Math.abs(at.pitch) > FRAME_LIMIT) {
        this.#modelFrame += at.pitch > 0 ? 90 : -90
        at = read()
      }
      this.#modelRoll.reset(at.roll)
      this.#modelPitch.reset(at.pitch)
      this.#modelYaw.reset(at.yaw)
      // drawn as reported until it was known for a tailsitter, the model turns from there; otherwise it starts there
      this.#noseUp = this.#drawnAsReported ? this.#modelFrame - reported : this.#modelFrame
      this.#drawnAsReported = false
      this.#modelStarted = true
      this.#lastModel = now
    } else {
      this.#modelFrame += turned
      at = read()
      if (Math.abs(at.pitch) > FRAME_LIMIT) {
        this.#turnFrame(at.pitch > 0 ? 90 : -90)
        at = read()
      }
    }
    const angles = {
      roll: this.#modelRoll.updateAngle(at.roll, now), pitch: this.#modelPitch.updateAngle(at.pitch, now), yaw: this.#modelYaw.updateAngle(at.yaw, now),
    }
    const dt = Math.max(0, Math.min(0.5, (now - this.#lastModel) / 1000))
    this.#lastModel = now
    this.#noseUp += (this.#modelFrame - this.#noseUp) * (1 - Math.exp(-dt / NOSE_UP_EASE))
    // a tailsitter that loops: whole turns leave the model where it is
    const turns = 360 * Math.trunc(this.#modelFrame / 360)
    this.#modelFrame -= turns
    this.#noseUp -= turns
    this.model = { ...angles, noseUp: this.#noseUp }
  }
  /** The smoothed angles go along into the new frame with their rates, so the model is drawn where it was. */
  #turnFrame(step: number): void {
    const [roll, pitch, yaw] = [this.#modelRoll.value, this.#modelPitch.value, this.#modelYaw.value]
    const to = toEuler(pitchedUp(fromEuler(roll, pitch, yaw), -step))
    this.#modelRoll.shift(wrap180(to.roll - roll))
    this.#modelPitch.shift(wrap180(to.pitch - pitch))
    this.#modelYaw.shift(wrap180(to.yaw - yaw))
    this.#modelFrame += step
    this.#noseUp += step
  }
}
