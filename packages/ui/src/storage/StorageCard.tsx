import { STORAGE_KINDS, type StorageKind } from '@tgcs/core/api/services.ts'
import { useCallback, useEffect, useState } from 'react'
import { Button, Card, KeyValue } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { formatSize } from '../windows/maps/text.ts'
import { clearStorage, stored } from './clear.ts'

/** What it was the last time, shown until it is known again: a large map cache takes a while to count */
let known: Partial<Record<StorageKind, number>> = {}

/** In SETTINGS: what the app's files take of the disk, and the way to be rid of them. */
export function StorageCard() {
  const [sizes, setSizes] = useState(known)
  const read = useCallback((kind: StorageKind, signal?: AbortSignal) => services.call('storage.size', { kind }, signal && { signal }).then(({ bytes }) => {
    known = { ...known, [kind]: bytes }
    setSizes(known)
  }, () => undefined), [])
  useEffect(() => {
    const left = new AbortController()
    for (const kind of STORAGE_KINDS) void read(kind, left.signal)
    return () => left.abort()
  }, [read])
  return (
    <Card title="Storage">
      {STORAGE_KINDS.map((kind) => {
        const bytes = sizes[kind]
        return (
          <KeyValue key={kind} name={stored[kind].label}>
            <span className="n">{bytes === undefined ? '…' : formatSize(bytes)}</span>
            <Button size="small" variant="danger-text" disabled={!bytes} aria-label={stored[kind].title}
              onClick={() => void clearStorage(kind).then((asked) => { if (asked) void read(kind) })}>Delete</Button>
          </KeyValue>
        )
      })}
    </Card>
  )
}
