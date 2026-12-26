import './hud-video.css'
import { useEffect, useState } from 'react'
import { groundFade } from '../hud/Hud.tsx'
import { VideoPicture } from './VideoPicture.tsx'
import { isShown, useVideo } from './store.ts'

/**
 * The video behind the HUD. TP HUD.cs: cut to fit when the HUD's shape is free, else stretched to it. By the maintainer it
 * comes in and goes out over a while and does not snap: out of a blur, a little larger, as the HUD's own sky and ground go
 * (hud/Hud.tsx), and back into it under them as they return. For that its last picture stays until they are there.
 */
export function HudBackground({ free }: { free: boolean }) {
  const shown = useVideo((s) => isShown(s.hud))
  // it has to be there to receive the first picture, which is what makes it shown
  const on = useVideo((s) => s.hud.source !== null)
  const [leaving, setLeaving] = useState(false)
  const [was, setWas] = useState(shown)
  if (was !== shown) {
    setWas(shown)
    setLeaving(was && !shown && groundFade() > 0)
  }
  useEffect(() => {
    if (!leaving) return
    // a little longer than the ground takes, which starts with the HUD's next picture: never bare between the two
    const timer = setTimeout(() => setLeaving(false), groundFade() + 120)
    return () => clearTimeout(timer)
  }, [leaving])
  if (!on && !leaving) return null
  return <VideoPicture channel="hud" fit={free ? 'cover' : 'fill'} keep className={shown ? 'vid-in' : leaving ? 'vid-out' : undefined} style={{ position: 'absolute', inset: 0, visibility: shown || leaving ? 'visible' : 'hidden' }} />
}
/** While there is video the HUD leaves out its horizon. */
export const useHudVideo = (): boolean => useVideo((s) => isShown(s.hud))
