import './gimbal.css'
import { Suspense, useEffect, useRef, type ReactNode } from 'react'
import { lazy } from '../components/lazy.ts'
import type { MenuEntry } from '../components/index.ts'
import { coverMap } from '../fly/map/edges.ts'
import { MapMarker } from '../map/index.ts'
import { can, inBrowser } from '../stores/browser.ts'
import { isMobile } from '../stores/form.ts'
import { fromLaptop } from './feed.ts'
import { placeGimbal, popOutGimbal, useGimbal } from './gimbal.ts'

const GimbalVideo = lazy(() => import('./GimbalVideo.tsx'))
/** FLY's map with the gimbal's video over it or in its corner. */
export function GimbalStage({ children }: { children: ReactNode }) {
  const { place, miniMap } = useGimbal(), video = useRef<HTMLDivElement>(null)
  // in its corner it covers what the map has there
  useEffect(() => {
    const el = video.current
    if (place !== 'mini' || !el) return
    const watch = new ResizeObserver(() => coverMap('gimbal', [{ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }]))
    watch.observe(el)
    watch.observe(el.parentElement!)
    return () => {
      watch.disconnect()
      coverMap('gimbal', [])
    }
  }, [place])
  return (
    <div className={`mapstage ${place}${place === 'full' && !miniMap ? ' nomap' : ''}`}>
      <div className="mapbox">{children}</div>
      {place !== 'off' && <div className="gvbox" ref={video}><Suspense><GimbalVideo onMap /></Suspense></div>}
    </div>
  )
}
/** The ground under the mouse in the gimbal's picture. */
export function GimbalPointer() {
  const at = useGimbal((s) => s.pointer)
  return at && <MapMarker at={{ lat: at.lat, lng: at.lng }}><div className="gdot" role="img" aria-label="Where the mouse points in the gimbal’s video" /></MapMarker>
}
/** Nothing in a browser, which gets no camera's stream but that of a computer it has joined. */
export const gimbalMenu = (): MenuEntry[] => (inBrowser && !fromLaptop() ? [] : [
  'divider',
  { label: 'Video full sized', onSelect: () => { placeGimbal('full') } },
  { label: 'Video mini', onSelect: () => { placeGimbal('mini') } },
  ...(can.windows && !isMobile() ? [{ label: 'Video pop out', onSelect: popOutGimbal }] : []),
])
