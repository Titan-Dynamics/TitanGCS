/** Display units. The state is SI; a value is converted where it is shown. TP MainV2.cs ChangeUnits, CurrentState.cs toDistDisplayUnit. */
import { formatFixed } from '../mission/dotnet.ts'

/** TP's setting values: distunits, altunits, speedunits */
export type DistanceUnit = 'Meters' | 'Feet'
export type SpeedUnit = 'meters_per_second' | 'fps' | 'kph' | 'mph' | 'knots'

export interface Unit {
  /** SI times this is the display's value */
  readonly multiplier: number
  readonly name: string
}
export interface DisplayUnits {
  readonly dist: Unit
  readonly alt: Unit
  readonly speed: Unit
}

export const DISTANCE_UNITS: Readonly<Record<DistanceUnit, Unit>> = {
  Meters: { multiplier: 1, name: 'm' },
  Feet: { multiplier: 3.2808399, name: 'ft' },
}
export const SPEED_UNITS: Readonly<Record<SpeedUnit, Unit>> = {
  meters_per_second: { multiplier: 1, name: 'm/s' },
  fps: { multiplier: 3.2808399, name: 'fps' },
  kph: { multiplier: 3.6, name: 'kph' },
  mph: { multiplier: 2.23693629, name: 'mph' },
  knots: { multiplier: 1.94384449, name: 'kts' },
}

const pick = <K extends string>(table: Readonly<Record<K, Unit>>, key: string | null | undefined, otherwise: K): Unit =>
  (key && Object.hasOwn(table, key) && table[key as K]) || table[otherwise]

/** The units the settings choose; metric for one not set. */
export function displayUnits(settings: { distunits?: string | null; altunits?: string | null; speedunits?: string | null } = {}): DisplayUnits {
  return {
    dist: pick(DISTANCE_UNITS, settings.distunits, 'Meters'),
    alt: pick(DISTANCE_UNITS, settings.altunits, 'Meters'),
    speed: pick(SPEED_UNITS, settings.speedunits, 'meters_per_second'),
  }
}
export const SI_UNITS: DisplayUnits = displayUnits()

export const toDistDisplayUnit = (u: DisplayUnits, v: number): number => v * u.dist.multiplier
export const toAltDisplayUnit = (u: DisplayUnits, v: number): number => v * u.alt.multiplier
export const toSpeedDisplayUnit = (u: DisplayUnits, v: number): number => v * u.speed.multiplier
export const fromDistDisplayUnit = (u: DisplayUnits, v: number): number => v / u.dist.multiplier
export const fromAltDisplayUnit = (u: DisplayUnits, v: number): number => v / u.alt.multiplier
export const fromSpeedDisplayUnit = (u: DisplayUnits, v: number): number => v / u.speed.multiplier

/** The multiplier of a `fieldInfo` unit: 'dist', 'alt', 'speed' and 'speed/s' follow the settings, any other is shown as it is. */
export function unitMultiplier(u: DisplayUnits, unit: string): number {
  switch (unit) {
    case 'dist': return u.dist.multiplier
    case 'alt': return u.alt.multiplier
    case 'speed':
    case 'speed/s': return u.speed.multiplier
    default: return 1
  }
}
/** Its name: 'ft' for 'alt', '°' for '°'. */
export function unitName(u: DisplayUnits, unit: string): string {
  switch (unit) {
    case 'dist': return u.dist.name
    case 'alt': return u.alt.name
    case 'speed': return u.speed.name
    case 'speed/s': return `${u.speed.name}/s`
    default: return unit
  }
}

export interface Localized {
  /**
   * The number is written by toLocaleString with fixed digits, for `locale` (the system's when it isn't given),
   * not by toFixed. A locale alone does the same.
   */
  localized?: boolean
  locale?: string
}
const localNumber = (o: Localized): ((v: number, decimals: number) => string) | undefined =>
  o.localized === true || o.locale !== undefined
    ? (v, decimals) => v.toLocaleString(o.locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : undefined

export interface UnitTextOptions extends Localized {
  /** the text for a value that is not finite; without it, toFixed writes 'NaN' */
  none?: string
  /** '+' before a value of 0 or more */
  signed?: boolean
}
/** An SI value in the user's unit, by toFixed: '120 ft', '3.5 m/s'. */
export function unitText(u: DisplayUnits, of: 'dist' | 'alt' | 'speed', si: number, decimals = 0, o: UnitTextOptions = {}): string {
  if (o.none !== undefined && !Number.isFinite(si)) return o.none
  const v = si * u[of].multiplier
  const number = localNumber(o)?.(v, decimals) ?? v.toFixed(decimals)
  return `${o.signed === true && v >= 0 ? '+' : ''}${number} ${u[of].name}`
}

/**
 * A distance in meters or feet as whole numbers, then in km or miles with 2 decimals from 1000 m or 5280 ft. Not
 * localized, it rounds by formatFixed: a half away from 0, at 15 significant digits.
 */
export function distanceText(u: DisplayUnits, meters: number, o: Localized = {}): string {
  const { name, multiplier } = u.dist
  const v = meters * multiplier
  const write = localNumber(o) ?? ((x: number, decimals: number) => formatFixed(x, decimals))
  if (name === 'ft' && v >= 5280) return `${write(v / 5280, 2)} mi`
  if (name !== 'ft' && v >= 1000) return `${write(v / 1000, 2)} km`
  return `${write(v, 0)} ${name}`
}
