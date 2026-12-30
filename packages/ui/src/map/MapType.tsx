import { useState } from 'react'
import { Icon, Menu } from '../components/index.ts'
import { useSetting } from '../stores/index.ts'
import { pickProvider, useProviders } from './MapView.tsx'

/** Which map it is, over the zoom's bar. Every screen's map shares it. */
export function MapType() {
  const providers = useProviders()
  const [type, setType] = useSetting('MapType', '')
  const [anchor, setAnchor] = useState<Element>()
  const shown = pickProvider(providers, type)
  return (
    <>
      <button type="button" className="pill s12 map-type" aria-haspopup="menu" aria-label={`Map type: ${shown?.name ?? ''}`} onClick={(e) => setAnchor(e.currentTarget)}>{shown?.name ?? 'Map type'}<Icon name="down" size={12} /></button>
      {anchor && <Menu anchor={anchor} placement="below-end" label="Map type" onClose={() => setAnchor(undefined)} entries={providers.map((p) => ({
        label: p.name, ...(p.id === shown?.id && { icon: 'check' as const }), onSelect: () => setType(p.id),
      }))} />}
    </>
  )
}
