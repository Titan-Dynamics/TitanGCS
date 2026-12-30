import { useState, type KeyboardEvent } from 'react'
import { Button, cx, Popover, type Anchor } from '../../components/index.ts'
import { MOST_GRID, type Grid } from '../layout/model.ts'

const { columns: ACROSS, rows: DOWN } = MOST_GRID
const places = Array.from({ length: ACROSS * DOWN }, (_, i) => ({ columns: (i % ACROSS) + 1, rows: Math.floor(i / ACROSS) + 1 }))
const same = (a: Grid | undefined, b: Grid) => a?.columns === b.columns && a.rows === b.rows

/** How many columns and rows the dashboard has, picked by its last place; TP asks for two numbers (FlightData.cs setViewCountToolStripMenuItem_Click). */
export function GridPicker({ anchor, grid, count, onPick, onClose }: { anchor: Anchor; grid: Grid | undefined; /** the tiles there are */ count: number; onPick(grid: Grid | undefined): void; onClose(): void }) {
  const [over, setOver] = useState(grid), start = grid ?? places[0]!, room = over ? over.columns * over.rows - count : 0
  const pick = (g: Grid | undefined) => {
    onPick(g)
    onClose()
  }
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = [...e.currentTarget.children].indexOf(e.target as Element), column = at % ACROSS
    const to = { ArrowLeft: column > 0 ? at - 1 : at, ArrowRight: column < ACROSS - 1 ? at + 1 : at, ArrowUp: at - ACROSS, ArrowDown: at + ACROSS }[e.key]
    if (at < 0 || to === undefined) return
    e.preventDefault()
    const next = e.currentTarget.children[to]
    if (next instanceof HTMLElement) next.focus()
  }
  return (
    <Popover anchor={anchor} onClose={onClose} role="dialog" label="Columns and Rows" className="menu dash-grid">
      <div className="places" role="group" aria-label="Columns and Rows" style={{ gridTemplateColumns: `repeat(${ACROSS},1fr)` }} onKeyDown={keys} onPointerLeave={() => setOver(grid)}>
        {places.map((g) => (
          <button key={`${g.columns}x${g.rows}`} type="button" aria-label={`${g.columns} × ${g.rows}`} aria-pressed={same(grid, g)} tabIndex={same(start, g) ? 0 : -1} data-autofocus={same(start, g) || undefined}
            className={cx(over && g.columns <= over.columns && g.rows <= over.rows && 'in')} onPointerEnter={() => setOver(g)} onFocus={() => setOver(g)} onClick={() => pick(g)} />
        ))}
      </div>
      <div className="line">
        <b className="n">{over ? `${over.columns} × ${over.rows}` : 'Automatic'}</b>
        <span className="t2 el">{room < 0 ? `Not shown: ${-room}` : room > 0 ? `Empty: ${room}` : ''}</span>
        <span className="grow" />
        <Button size="small" disabled={!grid} onClick={() => pick(undefined)}>Automatic</Button>
      </div>
    </Popover>
  )
}
