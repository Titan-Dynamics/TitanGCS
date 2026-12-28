import { describe, expect, it } from 'vitest'
import * as enums from '../../src/mavlink/generated/enums.ts'
import { MAV_CMD, MAV_GENERATOR_STATUS_FLAG, MAV_RESULT, MAV_TYPE, MAV_SYS_STATUS_SENSOR } from '../../src/mavlink/generated/enums.ts'
import { enumFlags, enumName, enumWords } from '../../src/mavlink/names.ts'

describe('enumName', () => {
  it('gives a value its name, and none for one the enum lacks', () => {
    expect(enumName(MAV_RESULT, 1)).toBe('TEMPORARILY_REJECTED')
    expect(enumName(MAV_TYPE, MAV_TYPE.QUADROTOR)).toBe('QUADROTOR')
    expect(enumName(MAV_CMD, 22)).toBe('TAKEOFF')
    expect(enumName(MAV_RESULT, 999)).toBeUndefined()
    expect(enumName(MAV_RESULT, NaN)).toBeUndefined()
  })
  it('is what looking through the entries gives, for every generated enum', () => {
    for (const e of Object.values(enums)) {
      if (e instanceof Set) continue
      const table = e as Readonly<Record<string, number>>
      for (const v of [...Object.values(table), -1, 0.5]) expect(enumName(table, v)).toBe(Object.entries(table).find(([, x]) => x === v)?.[0])
    }
  })
})

describe('enumFlags', () => {
  it('names the bits that are set, in order', () => {
    expect(enumFlags(MAV_GENERATOR_STATUS_FLAG, 4 | 1 | 524288)).toEqual(['OFF', 'GENERATING', 'START_INHIBITED'])
    expect(enumFlags(MAV_GENERATOR_STATUS_FLAG, 2n | (1n << 40n))).toEqual(['READY'])
    expect(enumFlags(MAV_SYS_STATUS_SENSOR, 0)).toEqual([])
    expect(enumFlags(MAV_GENERATOR_STATUS_FLAG, NaN)).toEqual([])
  })
})

describe('enumWords', () => {
  it('turns a name into words', () => {
    expect(enumWords('FIXED_WING')).toBe('Fixed Wing')
    expect(enumWords('_3D_FIX')).toBe('3d Fix')
    expect(enumWords('_3D_FIX', { digits: true })).toBe('3D Fix')
    expect(enumWords('VTOL_TILTROTOR', { keep: new Set(['VTOL']) })).toBe('VTOL Tiltrotor')
    expect(enumWords('GENERIC_MULTIROTOR', { case: 'sentence' })).toBe('Generic multirotor')
    expect(enumWords('CAA_REGISTRATION_ID', { case: 'sentence', keep: new Set(['CAA', 'UTM', 'ID']) })).toBe('CAA registration ID')
    expect(enumWords('OVERTEMP_WARNING', { case: 'lower' })).toBe('overtemp warning')
    expect(enumWords('Type 7', { case: 'sentence' })).toBe('Type 7')
  })
  it('writes what the converters it replaces wrote', () => {
    const KEEP = new Set(['VTOL', 'GCS', 'ADSB', 'OSD', 'IMU', 'GPS', 'PX4'])
    const ACRONYMS = new Set(['VTOL', 'GCS', 'ADSB', 'SITL', 'UAV', 'IMU', 'GPS', 'ODID'])
    for (const name of Object.keys(MAV_TYPE)) {
      expect(enumWords(name, { keep: KEEP })).toBe(name.split('_').filter(Boolean).map((p) => (KEEP.has(p) ? p : p.slice(0, 1).toUpperCase() + p.slice(1).toLowerCase())).join(' '))
      expect(enumWords(name, { keep: ACRONYMS, digits: true })).toBe(name.split('_').filter(Boolean).map((w) => (ACRONYMS.has(w) || /\d/.test(w) ? w : w[0]! + w.slice(1).toLowerCase())).join(' '))
      const t = name.replaceAll('_', ' ').toLowerCase()
      expect(enumWords(name, { case: 'sentence' })).toBe(t.charAt(0).toUpperCase() + t.slice(1))
    }
    for (const name of Object.keys(MAV_GENERATOR_STATUS_FLAG)) expect(enumWords(name, { case: 'lower' })).toBe(name.toLowerCase().replaceAll('_', ' '))
  })
})
