import { expect, test } from 'vitest'
import { movedSettings } from '../src/stores/moved-settings.ts'

test("the weather's one switch goes over into its three", () => {
  expect(movedSettings({ Weather_Wind: 'True' })).toEqual({})
  expect(movedSettings({ Map_Weather: 'True', Weather_Rain: 'False' })).toEqual({ Map_Weather: null, Weather_Wind: true, Weather_Clouds: true, Weather_Rain: null })
  // off as a whole: none comes on by itself
  expect(movedSettings({ Map_Weather: 'False', Weather_Wind: 'True' })).toEqual({ Map_Weather: null, Weather_Wind: null, Weather_Clouds: null, Weather_Rain: null })
})
