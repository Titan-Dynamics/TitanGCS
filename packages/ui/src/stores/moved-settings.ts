import { parseSetting } from '@tgcs/core/settings/text.ts'

/** What is to be written, null to take one away, so that settings kept under a former name or meaning go on as they were. */
export function movedSettings(values: Readonly<Record<string, string>>): Record<string, boolean | null> {
  const weather = values['Map_Weather']
  if (weather === undefined) return {}
  // one switch over the three, which were on until turned off; now each is off until turned on
  const on = parseSetting(weather, false)
  return { Map_Weather: null, ...Object.fromEntries(['Weather_Wind', 'Weather_Clouds', 'Weather_Rain'].map((key) => [key, on && parseSetting(values[key], true) ? true : null])) }
}
