import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cellOf } from '../src/map/airspace/sheet.ts'
import { sprite } from '../src/map/airspace/trafficModels.ts'

describe("an aircraft's model", () => {
  it('is its type where that is known, else its category', () => {
    expect(sprite('A3', 'B738')).toEqual({ name: 'large', scale: 0.625 })
    expect(sprite('a3', 'b77w')).toEqual({ name: 'widebody_twin', scale: 0.75 })
    expect(sprite('A2')).toEqual({ name: 'business_jet', scale: 0.5 })
    expect(sprite('A0', 'C172')).toEqual({ name: 'light', scale: 0.5 })
    expect(sprite('B1', 'ZZZZ')).toEqual({ name: 'glider', scale: 0.5 })
  })
  it('is its category on the ground, whatever its type, and unknown with neither', () => {
    expect(sprite('C1', 'B738').name).toBe('emergency_surface')
    expect(sprite('', '')).toEqual({ name: 'unknown', scale: 0.5 })
    expect(sprite('B5')).toEqual({ name: 'unknown', scale: 0.5 })
  })
  it('has a flat picture of its own in the sheet, and one that is not there has the unknown one’s', () => {
    const names = readdirSync(join(import.meta.dirname, '../src/map/airspace/models')).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))
    expect(names).toHaveLength(29)
    expect(new Set(names.map((n) => cellOf(n).join())).size).toBe(names.length)
    expect(cellOf('light')).toEqual([0, 0])
    expect(cellOf('line_obstacle')).toEqual([4, 3])
    expect(cellOf('nothing')).toEqual(cellOf('unknown'))
  })
})
