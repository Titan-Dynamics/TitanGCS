import { useRef } from 'react'
import { toClipboard, useContextMenu } from '../components/index.ts'
import { useSetting } from '../stores/index.ts'
import { useFitted } from '../theme/motion.ts'
import { coordSystem, coordText, copyText, nextSystem } from './coords.ts'
import type { LngLat } from './MapView.tsx'

/**
 * A position in the coordinate system the maps share, and its height, which Copy All may say in other words. A press shows the next
 * system; its menu copies it.
 */
export function WherePill({ at, height, copied = height }: { at: LngLat | undefined; height?: string | undefined; copied?: string | undefined }) {
  const [text, setText] = useSetting('Map2D_CoordinateSystem', 'GEO')
  const system = coordSystem(text), place = at ? coordText(at, system) ?? '-' : 'No position'
  const pill = useRef<HTMLButtonElement>(null), shown = at && height
  useFitted(pill, `${system} ${place.length} ${shown?.length}`)
  const { onContextMenu, menu } = useContextMenu(() => [
    { label: 'Copy Location', disabled: !at, onSelect: () => at && toClipboard(copyText(at, system)) },
    { label: 'Copy All', disabled: !at, onSelect: () => toClipboard([system, place.replace(/\s+/g, ' '), copied].filter(Boolean).join(' ')) },
  ], 'Position')
  return (
    <>
      <button ref={pill} type="button" className="pill where n s12" data-tip="Press for the next coordinate system, right-click to copy" onClick={() => setText(nextSystem(system))} onContextMenu={onContextMenu}>
        <span key={system} data-flip={system} className="cy">{system}</span>
        <span key={`${system} ${!!at}`} data-flip={`${system} ${!!at}`}>{place}</span>
        {shown && <span data-flip="height" className="t2 note">{shown}</span>}
      </button>
      {menu}
    </>
  )
}
