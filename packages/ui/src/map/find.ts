/** Asks for a place: its coordinates in any of the systems, which are read here, or a name, which is looked up. */
import { prompt, showMessage } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { readPlace } from './coords.ts'

/** Undefined where none was given or found, which the person has been told by then. */
export async function askPlace(): Promise<{ lat: number; lng: number; typed: boolean } | undefined> {
  const query = (await prompt({ title: 'Find Location', label: 'Enter a location to search for:', placeholder: 'Name, lat/lon, UTM or MGRS', action: 'Find' }))?.trim()
  if (!query) return undefined
  const typed = readPlace(query)
  if (typed) return { ...typed, typed: true }
  let reason = 'Nothing by that name'
  try {
    const found = await services.call('geocode.search', { query })
    if (found) return { lat: found.lat, lng: found.lng, typed: false }
  } catch (e) {
    reason = e instanceof Error ? e.message : String(e)
  }
  await showMessage('Find Location', `Could not find location: '${query}'\nReason: ${reason}`)
  return undefined
}
