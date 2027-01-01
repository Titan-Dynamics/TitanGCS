/** Turns logs into other files. */
import './analysis.css'
import { useState } from 'react'
import { Button, Checkbox, cx, Field, NumberField, showError, Tiles, working } from '../components/index.ts'
import { can } from '../stores/browser.ts'
import { desktop, services } from '../stores/index.ts'
import { formatOf, formats, takes, useConvert } from './formats.ts'
import { chooseLogs, fileName, showInFolder } from './open.tsx'

export default function Convert() {
  const { paths, to } = useConvert()
  const f = formatOf(to)
  const [pieces, setPieces] = useState(2)
  const [types, setTypes] = useState('')
  const [folder, setFolder] = useState<string>()
  const [done, setDone] = useState<{ files: string[]; failed: { path: string; error: string }[] }>()
  const good = paths.filter((p) => takes(f, p))
  const run = async () => {
    setDone(undefined)
    const only = types.toUpperCase().split(/[\s,]+/).filter(Boolean)
    setDone(await working(f.label, (w) => services.call('logs.convert', { paths: good, to, ...(folder ? { folder } : {}), ...(to === 'split' ? { pieces } : {}), ...(to === 'csv' && only.length ? { types: only } : {}) }, w)))
  }
  return (
    <div className="col g12">
      <div className="fx g8"><Button variant={good.length ? 'default' : 'primary'} onClick={() => void chooseLogs('Pick logs', [{ name: 'Logs', extensions: [...f.of] }, { name: 'All files', extensions: ['*'] }]).then((p) => {
        if (!p.length) return
        setDone(undefined)
        useConvert.setState({ paths: p })
      })}>Pick Logs</Button><span className="t2 s12 el" data-tip={paths.join('\n')}>{paths.length === 0 ? 'No log is picked' : paths.length === 1 ? fileName(paths[0]!) : `${paths.length} logs`}</span></div>
      <Tiles label="Make" value={to} options={formats.map((x) => ({ value: x.to, title: x.label, text: x.text }))} onPick={(next) => {
        setDone(undefined)
        useConvert.setState({ to: next })
      }} />
      {to === 'split' && <NumberField width={170} start="Pieces" aria-label="Pieces" min={2} max={100} decimals={0} value={pieces} onChange={setPieces} />}
      {to === 'csv' && <Field aria-label="Only these messages" placeholder="Only these messages: GPS, ATT (all when empty)" value={types} onChange={setTypes} />}
      {can.folders && <div className="fx g8 s12">
        <Checkbox checked={folder === undefined} onChange={(on) => {
          if (on) setFolder(undefined)
          else desktop.call('file.choosePath', { title: 'Save in', directory: true, filters: [] }).then((p) => p && setFolder(p), (e: unknown) => showError('Save in', e))
        }}>Beside each log</Checkbox>{folder && <span className="t2 el">{folder}</span>}
      </div>}
      {paths.length > good.length && <span className="yl s12">{paths.length - good.length === 1 ? '1 of them is' : `${paths.length - good.length} of them are`} not a .{f.of.join(' or .')} and will be left out.</span>}
      {done && <div className="tile col g4 s12" role="status">
        <span className={cx('b', done.files.length ? 'gn' : 'yl')}>{done.files.length === 0 ? 'Nothing was made' : `Made ${done.files.length <= 4 ? done.files.map(fileName).join(', ') : `${done.files.length} files`}`}</span>
        {done.failed.map((x) => <span key={x.path} className="rd">{fileName(x.path)}: {x.error}</span>)}
        {done.files[0] && <div><Button size="small" onClick={() => showInFolder(done.files[0]!)}>Open Folder</Button></div>}
      </div>}
      <div><Button variant="primary" disabled={good.length === 0} onClick={() => void run()}>Convert</Button></div>
    </div>
  )
}
