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

test("TAK's row leaves the list of connections, and TAK is off unless its row was somebody's own", () => {
  const own = { Label: 'Mavlink default port', Enabled: true, Port: 14550, Protocol: 'Udp', Format: 'MAVLink', Direction: 'Inbound', ConfigString: '' }
  const tak = { Label: 'TAK multicast', Enabled: true, Port: 6969, Protocol: 'Udp', Format: 'CoT', Direction: 'Inbound', ConfigString: '239.2.3.1' }
  expect(movedSettings({ AutoConnect: JSON.stringify([own, tak]), AutoConnect_tak: 'True' })).toEqual({ AutoConnect_tak: null, AutoConnect: JSON.stringify([own]) })
  expect(movedSettings({ AutoConnect: JSON.stringify([{ ...tak, ConfigString: '239.9.9.9' }]) })).toEqual({ AutoConnect: '[]', CoT_listen_group: '239.9.9.9', CoT_listen_port: '6969', CoT_listen: true })
  expect(movedSettings({ AutoConnect: JSON.stringify([{ ...tak, Port: 7000, Enabled: false }]) })).toMatchObject({ CoT_listen_port: '7000', CoT_listen: false })
  // nothing of TAK's, or nothing saved
  expect(movedSettings({ AutoConnect: JSON.stringify([own]) })).toEqual({})
  expect(movedSettings({})).toEqual({})
})
