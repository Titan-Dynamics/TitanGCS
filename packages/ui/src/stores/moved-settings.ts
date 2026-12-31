import { parseSetting } from '@tgcs/core/settings/text.ts'
import { TAK_GROUP, TAK_PORT } from '../windows/outputs/cot-settings.ts'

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

/**
 * TAK's group was a row of the list of what connects by itself, on at first; now it is the Cursor on Target window's, off at first.
 * A row somebody gave another group or port was set up on purpose: it goes on there as it was.
 */
function tak(values: Readonly<Record<string, string>>): Record<string, boolean | string | null> {
  const out: Record<string, boolean | string | null> = values['AutoConnect_tak'] === undefined ? {} : { AutoConnect_tak: null }
  let list: unknown
  try {
    list = JSON.parse(values['AutoConnect'] ?? '')
  } catch { return out }
  if (!Array.isArray(list)) return out
  const isTak = (e: unknown) => (e as { Format?: unknown } | null)?.Format === 'CoT'
  const row = list.find(isTak) as { Enabled?: unknown; ConfigString?: unknown; Port?: unknown } | undefined
  if (!row) return out
  out['AutoConnect'] = JSON.stringify(list.filter((e) => !isTak(e)))
  const group = String(row.ConfigString ?? '').trim(), port = Number(row.Port)
  if ((group !== TAK_GROUP || port !== TAK_PORT) && values['CoT_listen'] === undefined) Object.assign(out, { CoT_listen_group: group, CoT_listen_port: String(port), CoT_listen: row.Enabled !== false })
  return out
}
