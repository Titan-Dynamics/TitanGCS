import { create } from 'zustand'
import type { LinkInfo, TransportSpec } from '@tgcs/core/api/link.ts'

/** A vehicle a plugin offers at an address. It is among the endpoints while it is not connected, so that a link to it that was closed can be opened again. */
export interface OfferedLink { id: string; name: string; transport: TransportSpec; /** `host:port`, as the link's label ends */ at: string; getParams: boolean }
export const useOfferedLinks = create<{ list: OfferedLink[] }>(() => ({ list: [] }))

/** Adds it; the function it gives takes it away again. */
export function offerLink(o: OfferedLink): () => void {
  useOfferedLinks.setState((s) => ({ list: [...s.list.filter((x) => x.id !== o.id), o] }))
  return () => useOfferedLinks.setState((s) => ({ list: s.list.filter((x) => x.id !== o.id) }))
}
/** Those with no link that is open or opening. */
export const freeOffers = (list: readonly OfferedLink[], links: readonly Pick<LinkInfo, 'kind' | 'label' | 'state'>[], connecting: readonly { label: string }[] = []): OfferedLink[] =>
  list.filter((o) => !links.some((l) => l.state !== 'closed' && l.kind === o.transport.kind && l.label.endsWith(o.at)) && !connecting.some((c) => c.label === o.name))
