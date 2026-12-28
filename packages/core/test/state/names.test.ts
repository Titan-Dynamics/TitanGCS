import { describe, expect, it } from 'vitest'
import { GPS_FIX_TYPE } from '../../src/mavlink/generated/enums.ts'
import { enumWords } from '../../src/mavlink/names.ts'
import { ALT_MODES } from '../../src/mission/items.ts'
import { MISSION_NOUNS, missionNoun } from '../../src/mission/item.ts'
import { GPS_FIX_NAMES, gpsFixName, gpsFixText } from '../../src/state/gps-fix.ts'
import { SEVERITY_SHORT, severityText } from '../../src/state/severity.ts'

describe('GPS fix', () => {
  it('names each GPS_FIX_TYPE', () => {
    const keep = new Set(['GPS', 'DGPS', 'RTK', 'PPP'])
    expect(GPS_FIX_NAMES).toEqual(Object.keys(GPS_FIX_TYPE).map((n) => enumWords(n, { keep, digits: true })))
    expect([gpsFixText(0), gpsFixText(3), gpsFixText(6), gpsFixText(8), gpsFixText(9)]).toEqual(['No GPS', '3D Fix', 'RTK Fixed', 'PPP', '9'])
  })
  it('is short where a chip has little room', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 12].map((f) => gpsFixText(f, 'short'))).toEqual(['No GPS', 'No Fix', '2D', '3D', 'DGPS', 'RTK Float', 'RTK', 'Static', 'PPP', '12'])
  })
  it('is as a flight record keeps it', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(gpsFixName)).toEqual(['No GPS', 'No Fix', '2D', '3D', 'DGPS', 'RTK Float', 'RTK Fixed', 'Static', 'PPP'])
    expect([gpsFixName(9), gpsFixName(-1)]).toEqual([null, null])
  })
})

describe('severity', () => {
  it('is short, or in words', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((s) => severityText(s))).toEqual([...SEVERITY_SHORT])
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((s) => severityText(s, 'words'))).toEqual(['Emergency', 'Alert', 'Critical', 'Error', 'Warning', 'Notice', 'Info', 'Debug'])
    expect([severityText(8), severityText(8, 'words')]).toEqual([undefined, undefined])
  })
})

describe('plans and altitude frames', () => {
  it('names a plan in a sentence', () => {
    expect([missionNoun(0), missionNoun(1), missionNoun(2)]).toEqual([...MISSION_NOUNS])
    expect(MISSION_NOUNS).toEqual(['mission', 'fence', 'rally points'])
  })
  it('has a word for each frame on the touch screens', () => {
    expect(ALT_MODES.map(({ mode, name, touch }) => [mode, name, touch])).toEqual([[3, 'Relative', 'Above home'], [0, 'Absolute', 'Absolute'], [10, 'Terrain', 'Terrain']])
  })
})
