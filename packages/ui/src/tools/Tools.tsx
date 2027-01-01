import './Tools.css'
import { useEffect, useState } from 'react'
import { Button, Card, cx, EmptyState } from '../components/index.ts'
import { isFinger, useMobile } from '../stores/form.ts'
import { useField, useSelectedKey } from '../stores/index.ts'
import { appWindows } from '../windows/registry.ts'
import { runTool, showWindow } from '../windows/WindowHost.tsx'
import { inColumns, toolList, type ToolRow } from './list.ts'
import ToolSearch, { useToolSearch } from './ToolSearch.tsx'

/** Every tool of the planner, a box for each group. TP temp.cs, temp.Layout.cs (Ctrl+F). */
export default function Tools() {
  const search = useToolSearch((s) => s.search)
  const connected = useSelectedKey() !== undefined
  useEffect(() => () => useToolSearch.setState({ search: '' }), [])
  const { groups, shown } = toolList(appWindows, search)
  const touch = useMobile(), [part, setPart] = useState<string>()
  const chosen = touch && !search.trim() ? (groups.find((g) => g.group === part) ?? groups[0])?.group : undefined
  return (
    <div className="tools">
      {touch && <ToolSearch />}
      {chosen && <div className="tparts" role="group" aria-label="Groups">{groups.map((g) => <button key={g.group} type="button" className={cx('tpart', g.group === chosen && 'on')} aria-pressed={g.group === chosen} onClick={() => setPart(g.group)}>{g.group}</button>)}</div>}
      {shown === 0 ? <EmptyState icon="search" title={`No tools match “${search.trim()}”.`} /> : (
        <div className={cx('tools-cols', search.trim() && 'found')}>
          {inColumns(groups.filter((g) => chosen === undefined || g.group === chosen), touch ? 1 : 3).map((column) => (
            <div key={column[0]!.group} className="col">
              {column.map(({ group, rows }) => (
                <Card key={group} title={group} aria-label={group}>{rows.map((r) => <Tool key={r.id} row={r} connected={connected} />)}</Card>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
const NOT_ARMED = new Set(['reboot-vehicle', 'safety-switch', 'force-accel', 'force-compass', 'restore-parameters', 'arm-and-takeoff', 'lock-up-autopilot'])
function Tool({ row, connected }: { row: ToolRow; connected: boolean }) {
  const [busy, setBusy] = useState(false)
  const press = async () => {
    if (!row.window.run) return showWindow(row.id)
    setBusy(true)
    await runTool(row.window)
    setBusy(false)
  }
  // a finger comes down on what was not meant: what stops an aircraft in the air is off while it is armed
  const armed = useField('armed', false), inFlight = isFinger() && armed && NOT_ARMED.has(row.id)
  const off = (row.needsVehicle && !connected) || inFlight
  return (
    <div className="tool" data-tip={row.text}>
      <span className="b el grow">{row.title}{inFlight && <span className="t2 s12"> Off while it is armed</span>}</span>
      <Button size="small" variant={row.danger ? 'danger-text' : 'default'} busy={busy} disabled={off} aria-label={`${row.press}: ${row.title}`} {...(off ? { tip: inFlight ? 'Off while it is armed' : 'Connect to a vehicle first' } : {})} onClick={() => void press()}>{row.press}</Button>
    </div>
  )
}
