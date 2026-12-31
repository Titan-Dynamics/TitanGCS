import { MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { expect, test } from 'vitest'
import { screenButton } from '../src/shell/navigation.ts'
import { driven } from '../src/stores/vehicles.ts'

const kind = (type: number) => driven({ type } as VehicleInfo)
test('FLY is DRIVE for what never flies, with a picture of it', () => {
  const T = MAV_TYPE
  expect([T.GROUND_ROVER, T.SURFACE_BOAT, T.SUBMARINE].map((t) => screenButton('fly', kind(t)))).toEqual(['rover', 'boat', 'sub'].map((icon) => ({ label: 'DRIVE', icon })))
  for (const v of [undefined, kind(T.QUADROTOR), kind(T.FIXED_WING), kind(T.ANTENNA_TRACKER)]) expect(screenButton('fly', v)).toEqual({ label: 'FLY', icon: 'fly' })
  // the others have one name, whatever is connected
  expect([screenButton('plan', 'boat'), screenButton('settings', 'boat')]).toEqual([{ label: 'PLAN', icon: 'plan' }, { label: 'SETTINGS', icon: 'gear' }])
})
