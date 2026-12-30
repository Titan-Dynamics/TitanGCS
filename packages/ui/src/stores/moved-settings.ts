import { autoDefaults, parseAutoList } from '@tgcs/core/link/auto-list.ts'
import { parseSetting } from '@tgcs/core/settings/text.ts'

/** What is to be written, null to take one away, so that settings kept under a former name or meaning go on as they were. */
export function movedSettings(values: Readonly<Record<string, string>>): Record<string, boolean | string | null> {
  return { ...clouds(values), ...weather(values), ...tak(values) }
}

/** Clouds were a switch for the real ones; now they are Off, Decorative or Realtime (map/cloud-setting.ts). */
function clouds({ Weather_Clouds: was }: Readonly<Record<string, string>>): Record<string, string> {
  return was !== undefined && /^(true|false)$/i.test(was) ? { Weather_Clouds: parseSetting(was, false) ? 'Realtime' : 'Off' } : {}
}

function weather(values: Readonly<Record<string, string>>): Record<string, boolean | string | null> {
  const weather = values['Map_Weather']
  if (weather === undefined) return {}
  // one switch over the three, which were on until turned off; now each is off until turned on
  const on = parseSetting(weather, false)
  return { Map_Weather: null, ...Object.fromEntries(['Weather_Wind', 'Weather_Clouds', 'Weather_Rain'].map((key) => [key, on && parseSetting(values[key], true) ? (key === 'Weather_Clouds' ? 'Realtime' : true) : null])) }
}

/** A list that was saved before TAK's row was one of the first gets it, once: one that is removed after that stays away. */
function tak(values: Readonly<Record<string, string>>): Record<string, boolean | string> {
  const json = values['AutoConnect'] ?? ''
  if (!json.trim() || values['AutoConnect_tak'] !== undefined) return {}
  const list = parseAutoList(json), first = autoDefaults.find((e) => e.Format === 'CoT')
  return { AutoConnect_tak: true, ...(first && !list.some((e) => e.Format === 'CoT') && { AutoConnect: JSON.stringify([...list, first]) }) }
}
