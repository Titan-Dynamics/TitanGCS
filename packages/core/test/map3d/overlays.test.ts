import { describe, expect, it } from 'vitest'
import { wallHeight } from '../../src/map3d/fence.ts'

describe('fence walls: TP FenceOverlay.cs', () => {
  it('go up to twice the height of the vehicle, or 200 m', () => {
    expect([wallHeight(100, undefined), wallHeight(100, 150), wallHeight(100, 400)]).toEqual([200, 200, 600])
  })
})
