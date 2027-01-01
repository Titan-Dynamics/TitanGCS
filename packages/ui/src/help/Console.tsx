import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LogLine } from '@tgcs/core/api/desktop.ts'
import { Button, Field, toClipboard } from '../components/index.ts'
import { desktop } from '../stores/index.ts'

const KEPT = 2000
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour12: false })
const lineText = (l: LogLine) => `${time(l.time)} ${l.source}: ${l.text}`

/** What every process of the app writes, the newest at the bottom. TP shows its console window (Help.cs, showconsole). */
export default function Console() {
  const [lines, setLines] = useState<LogLine[]>([])
  const [find, setFind] = useState('')
  // it goes on with what is written while its end is in view: scrolled up, it stays where it is read
  const log = useRef<HTMLDivElement>(null), atEnd = useRef(true)
  useEffect(() => {
    let waiting: LogLine[] = []
    const off = desktop.on('log', (l) => void waiting.push(l))
    void desktop.call('log.recent', {}).then(setLines, () => undefined)
    // a burst is drawn once
    const timer = setInterval(() => {
      if (!waiting.length) return
      const more = waiting
      waiting = []
      setLines((now) => [...now, ...more].slice(-KEPT))
    }, 200)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [])
  const shown = lines.filter((l) => lineText(l).toLowerCase().includes(find.trim().toLowerCase()))
  useLayoutEffect(() => { if (atEnd.current) log.current?.scrollTo(0, log.current.scrollHeight) }, [lines, find])
  return (
    <div className="col g8" style={{ height: 460, padding: 12 }}>
      <div className="fx g8"><Field aria-label="Find in the console" icon="search" placeholder="Find" value={find} onChange={setFind} /><span className="grow" />
        <Button onClick={() => toClipboard(shown.map(lineText).join('\n'))}>Copy</Button><Button onClick={() => setLines([])}>Clear</Button></div>
      <div ref={log} role="log" aria-label="Console" tabIndex={0} className="card" onScroll={(e) => { const { scrollHeight, scrollTop, clientHeight } = e.currentTarget; atEnd.current = scrollHeight - scrollTop - clientHeight < 24 }}
        style={{ flex: '1 1 0', minHeight: 0, overflow: 'auto', display: 'block', userSelect: 'text', font: '11.5px/1.55 ui-monospace,Menlo,Consolas,monospace', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {shown.map((l, i) => <div key={i} className={l.level === 'error' ? 'rd' : l.level === 'warning' ? 'yl' : 't2'}>{lineText(l)}</div>)}
        {!shown.length && <div className="t3">Nothing has been written.</div>}
      </div>
    </div>
  )
}
