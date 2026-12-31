import { useMemo, useRef, useState, type ReactNode } from 'react'
import { hex, readColor } from '@tgcs/core/theme/color.ts'
import { COLORS, tileOf, type AlertWhen, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { CLOCK, findUnit, fromBase, plannerUnits, toBase, unitsOf } from '@tgcs/core/dashboard/units.ts'
import { decimalsIn, hasUnits, isMeasure, unitFor, valueOf } from '@tgcs/core/dashboard/values.ts'
import { Button, Combobox, Dialog, Field, NumberField, Select, Tick, type Option } from '../../components/index.ts'
import { useUnits } from '../../stores/index.ts'
import { useLook } from '../../theme/theme.ts'
import { useCustomNames } from './live.ts'
import { valueOptions } from './ValueList.tsx'
import { smoothChoices } from '../inspector/graph.ts'

const alerts: Option<AlertWhen>[] = [{ value: 'Never', label: 'Never' }, { value: 'Below', label: 'When below' }, { value: 'Above', label: 'When above' }]
/** What a level or a bar's end can be typed as at most. */
const MOST = 1e7
/** In words, as Light Steel Blue, or its #rrggbb. */
const colorName = (color: string): string => (!readColor(color) ? 'None' : color.startsWith('#') ? color.toUpperCase() : color.replace(/(?<=[a-z])(?=[A-Z])/g, ' '))

/** TP DashboardTileWindow.cs. The tile shows each change as it is made; Cancel, or Escape, puts it back as it was. */
export function EditTile({ tile: kept, onChange, onRemove, onDone: done, onCancel }: {
  tile: DashboardTile; onChange(tile: DashboardTile): void; onRemove(): void; onDone(tile: DashboardTile): void; onCancel(): void
}) {
  const units = useUnits(), planner = useMemo(() => plannerUnits(units), [units]), customNames = useCustomNames(), /* the theme draws bars */ bars = useLook((s) => s.tile.range === 'bar')
  const [tile, setTile] = useState(kept), latest = useRef(kept)
  const show = (next: DashboardTile) => {
    latest.current = next
    setTile(next)
    onChange(next)
  }
  // with what the field being left has just given it
  const onDone = () => done({ ...latest.current, label: latest.current.label.trim() })
  const options = useMemo(() => valueOptions(customNames, planner), [customNames, planner])
  const value = valueOf(tile.value), unit = value && unitFor(value, tile.unit, planner), measure = value !== undefined && isMeasure(value)
  // levels and a bar's ends are typed in the tile's unit, or minutes for a clock
  const typed = unit?.key === CLOCK ? findUnit('time', 'min', planner) : unit
  const change = (more: Partial<DashboardTile>) => show({ ...latest.current, ...more })
  const row = (name: string, cell: ReactNode, inside = false) => <div className={inside ? 'line in' : 'line'}><span>{name}</span>{cell}</div>
  const number = (name: string, key: 'barFrom' | 'barTo' | 'caution' | 'warning') => (
    <NumberField
      onCard aria-label={name} min={-MOST} max={MOST} unit={(typed?.symbol ?? value?.symbol) || undefined}
      value={Number.isNaN(tile[key]) ? undefined : Number((typed ? fromBase(typed, tile[key]) : tile[key]).toFixed(3))} onChange={(v) => change({ [key]: typed ? toBase(typed, v) : v })}
    />
  )
  const tick = (name: string, key: 'trend') => row(name, <button type="button" className="tick" role="checkbox" aria-label={name} aria-checked={tile[key]} onClick={() => change({ [key]: !tile[key] })}><Tick on={tile[key]} /></button>)
  const color = readColor(tile.color), range = tile.gauge ? 'gauge' : tile.bar && bars ? 'bar' : 'none'
  return (
    <Dialog
      title="Dashboard Tile" width={360} onClose={onCancel}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        // what is being typed is taken first
        e.target.blur()
        setTimeout(onDone)
      }}
      footer={<>
        <Button variant="primary" onClick={onDone}>Done</Button>
        <Button onClick={onCancel}>Cancel</Button>
        <span className="grow" />
        <Button variant="danger-text" onClick={onRemove}>Remove</Button>
      </>}
    >
      <div className="dash-edit">
        {/* another value starts as that value is shown */}
        {row('Value', <Combobox onCard label="Value" options={options} value={tile.value} onChange={(v) => show(tileOf(v, { color: tile.color, trend: tile.trend, caution: NaN, warning: NaN }))} />)}
        {row('Label', <Field onCard aria-label="Label" value={tile.label} placeholder={value?.label ?? ''} onChange={(v) => change({ label: v })} />)}
        {value && hasUnits(value) && row('Units', (
          <Select onCard label="Units" value={tile.unit} onChange={(v) => change({ unit: v })} options={[{ value: '', label: `Default (${unitFor(value, '', planner)!.name})` }, ...unitsOf(value.quantity).map((u) => ({ value: u.key, label: u.name }))]} />
        ))}
        {measure && unit?.key !== CLOCK && row('Decimals', (
          <Select onCard label="Decimals" value={tile.decimals} onChange={(v) => change({ decimals: v })} options={[{ value: -1, label: `Default (${decimalsIn(value, unit)})` }, ...[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))]} />
        ))}
        {row('Color', (
          <label className="fx g8 hue">
            <input type="color" aria-label="Color" list="dash-colors" value={color ? hex(color).toLowerCase() : '#ffffff'} onChange={(e) => change({ color: e.target.value.toUpperCase() })} />
            <datalist id="dash-colors">{COLORS.map((c) => <option key={c} value={hex(readColor(c)!).toLowerCase()} />)}</datalist>
            <span>{colorName(tile.color)}</span>
          </label>
        ))}
        {measure && <>
          {tick('Trend', 'trend')}
          {/* how much the trend is smoothed, as the graphs are (by the maintainer) */}
          {tile.trend && row('Smoothing', <Select onCard label="Smoothing" value={tile.smooth} onChange={(v) => change({ smooth: v })} options={smoothChoices.map((c, i) => ({ value: i, label: c.name }))} />)}
          {row('Range', (
            <Select
              onCard label="Range" value={range} onChange={(v) => change({ bar: v === 'bar', gauge: v === 'gauge' })}
              options={[{ value: 'none', label: 'None' }, ...(bars ? [{ value: 'bar', label: 'Bar' } as const] : []), { value: 'gauge', label: 'Gauge' }]}
            />
          ))}
          {range !== 'none' && row('From, to', <span className="fx g8">{number('Range from', 'barFrom')}{number('Range to', 'barTo')}</span>, true)}
          {row('Alert', (
            // its levels start empty, as one can be left so
            <Select onCard label="Alert" value={tile.alert} options={alerts} onChange={(v) => change({ alert: v, ...(tile.alert === 'Never' && tile.caution === 0 && tile.warning === 0 && { caution: NaN, warning: NaN }) })} />
          ))}
          {tile.alert !== 'Never' && row('Caution at', number('Caution at', 'caution'), true)}
          {tile.alert !== 'Never' && row('Warning at', number('Warning at', 'warning'), true)}
        </>}
      </div>
    </Dialog>
  )
}
