/** What was last opened from the search, the newest first, by the ids of its entries. Kept in a setting. */
export const RECENT = 'search_recent'
/** more than are shown: a parameter is not there without its vehicle */
const KEPT = 12

export function readRecent(text: string): string[] {
  try {
    const list: unknown = JSON.parse(text || '[]')
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}
export const withRecent = (text: string, id: string): string => JSON.stringify([id, ...readRecent(text).filter((i) => i !== id)].slice(0, KEPT))
