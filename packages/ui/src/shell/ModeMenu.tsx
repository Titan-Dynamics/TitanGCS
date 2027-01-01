import './ModeMenu.css'
import { useId, useState } from 'react'
import { Field } from '../components/Field.tsx'
import { Popover } from '../components/Popover.tsx'
import { Tag } from '../components/Tag.tsx'
import { cx } from '../components/cx.ts'
import { Icon } from '../theme/Icon.tsx'
import type { Mode, usePins } from './modes.ts'
import { useReorder } from './reorder.ts'

/**
 * TP ToolStripVehicleState's list: the modes on the vehicle's switch, then those the person docked in the top bar, in the
 * order they were docked, which a drag changes, then the rest. Each has a mark that docks it. By the maintainer without TP's
 * stars, and with the place on the switch before each of its modes (`places`, of the parameters `from`1 to 6): they are
 * there, and in that order, because the vehicle's parameters say so.
 */
export function ModeMenu({ anchor, modes, configured, places, from, current, pins, onPick, onClose }: {
  anchor: Element; modes: readonly Mode[]; configured: readonly string[]; places: ReadonlyMap<string, readonly number[]>; from: string; current: string; pins: ReturnType<typeof usePins>; onPick(mode: string): void; onClose(): void
}) {
  const id = useId()
  const [search, setSearch] = useState('')
  const wanted = (m: string) => m.toLowerCase().includes(search.trim().toLowerCase())
  const order = new Intl.Collator('en')
  const first = configured.filter(wanted)
  const names = modes.map((m) => m.name)
  const docked = pins.pinned.filter((m) => names.includes(m) && !configured.includes(m) && wanted(m))
  const rest = names.filter((m) => !configured.includes(m) && !docked.includes(m) && wanted(m)).sort(order.compare)
  const all = [...first, ...docked, ...rest]
  const reorder = useReorder('y', docked, pins.movePin)
  const parts = configured.length > 0
  const [active, setActive] = useState(current)
  const at = all.includes(active) ? active : all[0]

  const line = (mode: string) => {
    const own = configured.includes(mode)
    return (
      <div
        key={mode} id={`${id}-${mode}`} role="option" aria-selected={mode === current} className={cx('mi', mode === at && 'on')} onPointerMove={() => setActive(mode)} onClick={() => onPick(mode)}
        ref={mode === at ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined} {...(docked.includes(mode) && reorder(mode))}
      >
        {/* a docked one is taken hold of here, to be dragged among the others */}
        {docked.includes(mode) && <Icon name="handle" size={14} className="hold" />}
        {/* where it is on the switch */}
        {own && <span className="place" aria-label={`${from}${places.get(mode)?.join(` and ${from}`) ?? ''}`}>{places.get(mode)?.join(',')}</span>}
        <span className={cx('txt', mode === current && 'bb')}>{mode}</span>
        {/* a configured mode is in the top bar as it is, where those are shown there */}
        {!(own && pins.all) && (
          <button type="button" tabIndex={-1} aria-label={`${pins.pinned.includes(mode) ? 'Undock' : 'Dock'} ${mode}`} data-tip={pins.pinned.includes(mode) ? 'Undock' : 'Dock in the top bar'} aria-pressed={pins.pinned.includes(mode)} onClick={(e) => {
            e.stopPropagation()
            pins.togglePin(mode)
          }}><Icon name="diamond" stroke={1.95} /></button>
        )}
      </div>
    )
  }
  return (
    <Popover anchor={anchor} onClose={onClose} role="dialog" label="Flight modes" className="menu modes">
      <Field
        onCard icon="search" placeholder="Search modes" aria-label="Search modes" value={search} onChange={setSearch} data-autofocus
        role="combobox" aria-expanded aria-controls={id} aria-activedescendant={at && `${id}-${at}`}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
          if (step && at) setActive(all[(all.indexOf(at) + step + all.length) % all.length] ?? at)
          else if (e.key === 'Enter' && at) onPick(at)
          else return
          e.preventDefault()
        }}
      />
      {/* Named parts where the vehicle's switch has modes: those, the docked ones if there are any, and the others. With none
          on the switch the list is one, the docked ones first, and has no names */}
      {parts && first.length > 0 && <div className="cap mh fx"><span className="grow">Configured modes</span><Tag>{`${from}X`}</Tag></div>}
      <div role="listbox" id={id} aria-label="Flight modes">
        {first.map(line)}
        {parts && docked.length > 0 && <>{first.length > 0 && <div className="ms" />}<div className="cap mh">Docked modes</div></>}
        {docked.map(line)}
        {parts && rest.length > 0 && <>{first.length + docked.length > 0 && <div className="ms" />}<div className="cap mh">Other modes</div></>}
        {rest.map(line)}
        {all.length === 0 && <div className="mh t3">No such mode</div>}
      </div>
    </Popover>
  )
}
