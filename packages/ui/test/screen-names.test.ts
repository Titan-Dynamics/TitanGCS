import { MAV_TYPE as T } from '@tgcs/core/mavlink/generated/enums.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { expect, test } from 'vitest'
import { screenButton } from '../src/shell/screen-button.ts'

const fly = (type: number, quadEnabled = false) => Object.values(screenButton('fly', { type } as VehicleInfo, quadEnabled)).join(' ')
test('FLY has the picture of what is connected, and is DRIVE for what never flies', () => {
  expect(screenButton('fly')).toEqual({ label: 'FLY', icon: 'fly' })
  expect([T.FIXED_WING, T.QUADROTOR, T.HEXAROTOR, T.HELICOPTER, T.VTOL_TILTROTOR].map((t) => fly(t))).toEqual(['FLY fly', 'FLY copter', 'FLY copter', 'FLY heli', 'FLY quadplane'])
  // a quadplane says it is a plane: its parameter tells
  expect(fly(T.FIXED_WING, true)).toBe('FLY quadplane')
  expect([T.GROUND_ROVER, T.SURFACE_BOAT, T.SUBMARINE].map((t) => fly(t))).toEqual(['DRIVE rover', 'DRIVE boat', 'DRIVE sub'])
  // the others have one, whatever is connected
  expect(screenButton('plan', { type: T.SURFACE_BOAT } as VehicleInfo)).toEqual({ label: 'PLAN', icon: 'plan' })
})
