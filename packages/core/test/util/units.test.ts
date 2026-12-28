import { describe, expect, it } from 'vitest'
import { significant } from '../../src/util/number.ts'
import { displayUnits, distanceText, SI_UNITS, unitText } from '../../src/util/units.ts'

const imperial = displayUnits({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' })

describe('unitText', () => {
  it('writes a value in the unit, by toFixed', () => {
    expect(unitText(SI_UNITS, 'alt', 120.4)).toBe('120 m')
    expect(unitText(imperial, 'alt', 100)).toBe(`${(100 * 3.2808399).toFixed(0)} ft`)
    expect(unitText(SI_UNITS, 'speed', 3.45, 1)).toBe('3.5 m/s')
    expect(unitText(imperial, 'speed', 10, 1)).toBe(`${(10 * 1.94384449).toFixed(1)} kts`)
    expect(unitText(imperial, 'dist', 1000)).toBe('3281 ft')
  })
  it('writes none, a sign or the locale as asked', () => {
    expect(unitText(SI_UNITS, 'alt', NaN)).toBe('NaN m')
    expect([unitText(SI_UNITS, 'alt', NaN, 0, { none: '?' }), unitText(SI_UNITS, 'alt', Infinity, 0, { none: '-' })]).toEqual(['?', '-'])
    expect([unitText(SI_UNITS, 'speed', 1.25, 1, { signed: true }), unitText(SI_UNITS, 'speed', 0, 1, { signed: true }), unitText(SI_UNITS, 'speed', -1.5, 1, { signed: true })])
      .toEqual(['+1.3 m/s', '+0.0 m/s', '-1.5 m/s'])
    expect(unitText(SI_UNITS, 'alt', 12345.6, 1, { locale: 'de-DE' })).toBe('12.345,6 m')
    expect(unitText(SI_UNITS, 'alt', 12345.6, 1, { localized: true, locale: 'en-US' })).toBe('12,345.6 m')
    expect(unitText(SI_UNITS, 'alt', 1.5, 0, { localized: true })).toBe(`${(1.5).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} m`)
  })
})

describe('distanceText', () => {
  it('turns to km from 1000 m and to miles from 5280 ft', () => {
    expect([distanceText(SI_UNITS, 950), distanceText(SI_UNITS, 1234), distanceText(imperial, 1000), distanceText(imperial, 1609.344)])
      .toEqual(['950 m', '1.23 km', '3281 ft', '1.00 mi'])
    expect(distanceText(SI_UNITS, 1005)).toBe('1.01 km')
  })
  it('writes for the locale where asked', () => {
    expect(distanceText(SI_UNITS, 12_345.678, { locale: 'de-DE' })).toBe('12,35 km')
    expect(distanceText(imperial, 100, { localized: true, locale: 'en-US' })).toBe('328 ft')
  })
  it('says what the summaries said', () => {
    for (const units of [SI_UNITS, imperial])
      for (const m of [0, 0.5, 304.79, 999.99, 1000, 1609.343, 1609.344, 5000, 123_456.789]) {
        const num = (v: number, d: number) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
        const v = m * units.dist.multiplier, feet = units.dist.name === 'ft', long = feet ? 5280 : 1000
        expect(distanceText(units, m, { locale: 'en-US' })).toBe(v >= long ? `${num(v / long, 2)} ${feet ? 'mi' : 'km'}` : `${num(v, 0)} ${units.dist.name}`)
      }
  })
})

describe('significant', () => {
  it('rounds to so many significant digits', () => {
    expect(significant(Math.fround(0.1), 7)).toBe(0.1)
    expect(significant(123.456789, 5)).toBe(123.46)
    expect(significant(12345678, 7)).toBe(12345680)
    expect(significant(0.000123456, 2)).toBe(0.00012)
    expect([significant(NaN, 7), significant(Infinity, 7), significant(-Infinity, 3), Object.is(significant(-0, 7), 0)]).toEqual([NaN, Infinity, -Infinity, true])
  })
})
