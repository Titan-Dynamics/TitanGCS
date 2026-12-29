import '../shell/PagedScreen.css'
import { useEffect, useRef } from 'react'
import { Card } from '../components/index.ts'
import Planner from '../config/pages/planner/Planner.tsx'
import Manager from '../plugins/Manager.tsx'
import { usePage } from '../shell/navigation.ts'

/**
 * The planner's own settings: TP's CONFIG > Planner, which by the maintainer has the button at the foot of the rail, and under
 * them the plugins (TP's Ctrl+P window, by the maintainer here), which Ctrl+P still goes to.
 */
export default function Settings() {
  const [page, setPage] = usePage<'' | 'plugins'>('settings', '')
  const plugins = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (page !== 'plugins') return
    plugins.current?.scrollIntoView({ block: 'start' })
    // once: the next time the screen is opened by its button, it is at its top
    setPage('')
  }, [page, setPage])
  return (
    <div className="body paged"><section className="grow pageview" aria-label="TitanGCS"><div className="scroll">
      <Planner />
      <div ref={plugins} className="settings-plugins"><Card title="Plugins"><Manager /></Card></div>
    </div></section></div>
  )
}
