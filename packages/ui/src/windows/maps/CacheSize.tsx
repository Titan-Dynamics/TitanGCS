import type { OfflineAreaStats } from '@tgcs/core/api/services.ts'
import { create } from 'zustand'
import { IconButton, showError } from '../../components/index.ts'
import { desktop } from '../../stores/index.ts'
import { formatSize, plural } from './text.ts'

interface Counted { /** each time it is counted again */ round: number; stats: Readonly<Record<string, OfflineAreaStats>>; cache: { bytes: number; tiles: number } | undefined }
/** What is on disk, of each area and in all, as Offline Maps counts it while it is open (OfflineMaps.tsx). */
export const useCounted = create<Counted>(() => ({ round: 0, stats: {}, cache: undefined }))
export const recount = () => useCounted.setState((s) => ({ round: s.round + 1 }))
/** What was counted is no longer shown. */
export const forgetCounted = () => useCounted.setState({ stats: {}, cache: undefined })

/** Beside the title of Offline Maps. */
export default function CacheSize() {
  const cache = useCounted((s) => s.cache)
  return (
    <div className="fx g6">
      <IconButton icon="folder" label="Open Folder" small filled onClick={() => void desktop.call('shell.openDataFolder', { folder: 'tiles' }).catch((e: unknown) => showError('Offline Maps', e))} />
      <span className="el" aria-live="polite">{cache ? `Cache: ${plural(cache.tiles, 'tile')}, ${formatSize(cache.bytes)}` : 'Cache: counting'}</span>
    </div>
  )
}
