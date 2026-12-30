import { expect, test } from 'vitest'
import { movedSettings } from '../src/stores/moved-settings.ts'

test("the weather's one switch goes over into its three", () => {
  expect(movedSettings({ Weather_Wind: 'True' })).toEqual({})
  expect(movedSettings({ Map_Weather: 'True', Weather_Rain: 'False' })).toEqual({ Map_Weather: null, Weather_Wind: true, Weather_Clouds: 'Realtime', Weather_Rain: null })
  // off as a whole: none comes on by itself
  expect(movedSettings({ Map_Weather: 'False', Weather_Wind: 'True' })).toEqual({ Map_Weather: null, Weather_Wind: null, Weather_Clouds: null, Weather_Rain: null })
})

test('the switch for real clouds goes over into the choice of clouds, once', () => {
  expect(movedSettings({ Weather_Clouds: 'True' })).toEqual({ Weather_Clouds: 'Realtime' })
  expect(movedSettings({ Weather_Clouds: 'False' })).toEqual({ Weather_Clouds: 'Off' })
  for (const kind of ['Off', 'Decorative', 'Realtime']) expect(movedSettings({ Weather_Clouds: kind })).toEqual({})
})

test('a list of connections saved before TAK was in it gets TAK\'s row once, and not again after it was removed', () => {
  const old = JSON.stringify([{ Label: 'Mavlink default port', Enabled: true, Port: 14550, Protocol: 'Udp', Format: 'MAVLink', Direction: 'Inbound', ConfigString: '' }])
  const moved = movedSettings({ AutoConnect: old })
  expect(moved['AutoConnect_tak']).toBe(true)
  expect((JSON.parse(moved['AutoConnect'] as string) as { Label: string; Format: string; Port: number; ConfigString: string }[]).map((e) => [e.Label, e.Format, e.ConfigString, e.Port]))
    .toEqual([['Mavlink default port', 'MAVLink', '', 14550], ['TAK multicast', 'CoT', '239.2.3.1', 6969]])
  expect(movedSettings({ AutoConnect: old, AutoConnect_tak: 'True' })).toEqual({})
  // none saved: the first ones, which have it
  expect(movedSettings({})).toEqual({})
})
