import { describe, expect, it } from 'vitest'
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
})
