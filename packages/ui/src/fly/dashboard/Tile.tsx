import { memo, useMemo, useState, type CSSProperties } from 'react'
import { barPart, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { unitsOf, type PlannerUnits } from '@tgcs/core/dashboard/units.ts'
import { baseOf, decimalsIn, PLUGIN, symbolIn } from '@tgcs/core/dashboard/values.ts'
import { formatG } from '@tgcs/core/mission/dotnet.ts'
import type { TileLayout } from '@tgcs/core/theme/index.ts'
import { cx, MenuButton } from '../../components/index.ts'
import { useDrawn } from '../../hud/drawn.ts'
import { usePluginReading } from '../../plugins/store.ts'
import { useScreenShown } from '../../shell/shown.ts'
import { readField, useSelectedKey } from '../../stores/index.ts'
import { onFields } from '../../stores/vehicles.ts'
import { useWarningColor } from '../../windows/warnings/follow.ts'
import { Icon } from '../../theme/Icon.tsx'
import { Arc } from './Arc.tsx'
import { BASELINE, BESIDE, CLOSE, FOOT, LOW, SIDE, TOP, fitNumber, fitTile, unitGap, unitPx, widthOf, type Sizes } from './arrange.ts'
import { lookOf, type Theme } from './look.ts'
import { Trend } from './Trend.tsx'
import { smoothChoices } from '../inspector/graph.ts'
import { leastSpan } from './trend-line.ts'
import { shownKey, tileShows, tileValue } from './reading.ts'

const BAR = 4
interface Props {
  at: number; tile: DashboardTile; left: number; top: number; width: number; height: number; sizes: Sizes; theme: Theme; layout: TileLayout; planner: PlannerUnits
  customNames: ReadonlyMap<string, string>; live: boolean; lifted: boolean
  onUnit(at: number, unit: string): void
}
/** the arrow of a unit's menu */
const ARROW = 11
/**
 * A tile: its label, its number as large as the tile has room for with its unit after it, and behind and under them the last minute's
 * trend and a bar. Past a level it has the level's color and a triangle. TP Dashboard.cs DrawTile. How they are put together is the
 * theme's (core/src/theme/format.ts, tileSchema).
 */
export const Tile = memo(function Tile({ at, tile, left, top, width, height, sizes: alike, theme, layout, planner, customNames, live, lifted, onUnit }: Props) {
  const of = tileValue(tile, customNames, planner), { value, field, unit } = of, measure = value !== undefined && of.measure
  const vehicle = useSelectedKey(), inSight = useScreenShown()
  // a plugin's value is read from the plugin, not from the vehicle's state: it renders for each of the plugin's, and is read here as that
  const own = usePluginReading(tile.value), ofPlugin = value?.name.startsWith(PLUGIN) === true
  const readRaw = (): unknown => (ofPlugin ? own : field === undefined ? 0 : readField<unknown>(field, vehicle) ?? 0)
  // it renders again only where its text, its level or its bar would be drawn otherwise, and not at all while out of sight
  const raw = useDrawn(readRaw, (r) => shownKey(tileShows(tile, of, r, planner, live)), onFields, inSight)
  const mark = useWarningColor(field)
  const { text, level, part } = tileShows(tile, of, raw, planner, live)
  // its trend reads the state itself, every reading and not only those the tile renders for
  const readReading = () => (value && field !== undefined ? baseOf(value, readRaw(), planner) : NaN)
  const symbol = value ? symbolIn(value, unit) : '', label = tile.label || (value?.label ?? tile.value)
  const marked = live ? mark : undefined
  const look = useMemo(() => lookOf(theme, { color: tile.color, mark: marked, level, live, only: layout.level === 'number' }), [theme, tile.color, marked, level, live, layout.level])

  const arc = measure && tile.gauge, bar = tile.bar && !arc && layout.range === 'bar' ? part : -1
  // from zero where its ends are either side of it, as for a climb rate
  const zero = Math.min(tile.barFrom, tile.barTo) < 0 && Math.max(tile.barFrom, tile.barTo) > 0 ? barPart(tile, 0) : 0
  // degrees go with the number, as 274°
  const above = layout.unit === 'label', fits = layout.numbers === 'fit', joins = symbol === '°' && !above, joined = joins ? text + symbol : text
  // the most figures it has had, for as long as it is the same value
  const what = `${tile.value}|${symbol}|${tile.decimals}`, [most, setMost] = useState({ what, length: 0 })
  const longest = Math.max(most.what === what ? most.length : 0, joined.length)
  if (most.what !== what || most.length !== longest) setMost({ what, length: longest })
  const choices = value && measure ? unitsOf(value.quantity) : [], picks = choices.length > 1
  // a unit there is no other for is a part of the label
  const unitText = joins || !symbol ? '' : above && !picks ? `(${symbol})` : symbol
  const beside = !above || !unitText ? { em: 0, px: 1 } : { em: widthOf(unitText, 'label', 100) * 0.0095, px: picks ? 17 : 4 }
  const sizes = fits ? fitTile({ width, height, label, beside, longest }, widthOf) : alike
  // the arrow of a unit after the number that can be changed
  const arrow = !above && picks && unitText && !arc ? ARROW + 2 : 0
  const edges = fits ? CLOSE : sizes.low ? LOW : { side: SIDE, top: TOP, foot: FOOT }, foot = edges.foot + (bar >= 0 ? BAR + (fits ? 4 : sizes.low ? 1 : 0) : 0)
  const room = { width: width - edges.side * 2, height: height - edges.top - sizes.line - foot }
  const line = tile.trend && measure && width > 10, aside = line && layout.trend === 'beside' && !arc
  const px = fitNumber(text, above ? '' : symbol, sizes.number, room.width - arrow - (aside ? BESIDE.gap + BESIDE.least : 0), widthOf)
  // by the most figures it has had, so that it keeps its place as they change
  const figures = aside ? Math.max(widthOf('0'.repeat(longest), 'number', px), widthOf(joined, 'number', px) + (!above && unitText ? unitGap(px) + widthOf(unitText, 'label', unitPx(px)) + arrow : 0)) : 0
  const small = { width: Math.min(px * BESIDE.width, Math.max(BESIDE.least, room.width - figures - BESIDE.gap)), height: px * BESIDE.height }
  const cut = !sizes.labeled || widthOf(label, 'label', sizes.label) + (beside.em * sizes.label + beside.px) > room.width - (look.alert ? sizes.line : 0)
  const tip = value && value.label !== label ? `${label} (${value.label})` : cut ? label : undefined
  const trendTop = fits ? Math.round(height * 0.45) - 3 : edges.top + sizes.line + Math.floor(room.height / 3)
  const style = {
    ...(!lifted && { translate: `${left}px ${top}px` }), width, height, color: look.ink, background: look.back, '--edge': lifted ? 'var(--cy)' : look.edge, '--hover': look.hover,
  } as CSSProperties
  const alert = look.alert && (
    <svg className="alert" viewBox="0 0 14 14" width={sizes.labeled ? sizes.line - 2 : 14} aria-hidden><path d="M7 0 14 14H0z" fill={look.alert} /><path d="M7 5.4V9.2M7 11.5v.1" stroke={look.alertInk} strokeWidth={1.75} strokeLinecap="round" /></svg>
  )
  const after = { fontSize: unitPx(px), color: look.unit, marginLeft: unitGap(px) }
  const unitMenu = (look: CSSProperties) => (
    <MenuButton className="unit" label={`Unit of ${label}`} style={look} entries={() => choices.map((u) => ({ label: symbolIn(value!, u), checked: u === unit, onSelect: () => onUnit(at, u.key) }))}>{unitText}<Icon name="down" size={ARROW} /></MenuButton>
  )
  return (
    <div
      data-part="tile" data-level={level} className={cx('tile', !live && 'dim', marked && 'warned', level !== 'normal' && level, lifted && 'lifted', layout.align === 'center' && 'mid')} style={style} data-at={at} data-tip={tip} role="group" tabIndex={0}
      aria-label={`${label} ${text}${symbol && ` ${symbol}`}${level === 'normal' ? '' : `, ${level}`}`}
    >
      {aside && (
        <div className="behind" data-part="tile-trend" style={{ left: 'auto', right: edges.side, width: small.width, height: small.height, top: edges.top + sizes.line + room.height / 2 + px * BASELINE - small.height / 2 }}>
          <Trend read={readReading} of={`${vehicle ?? ''}|${tile.value}`} window={smoothChoices[tile.smooth]?.window ?? 1} least={leastSpan(decimalsIn(value, unit), unit?.perBase)} live={live} width={small.width} height={small.height} look={look} />
        </div>
      )}
      {line && !aside && (
        <div className="behind" style={{ top: trendTop, bottom: foot }}>
          <Trend read={readReading} of={`${vehicle ?? ''}|${tile.value}`} window={smoothChoices[tile.smooth]?.window ?? 1} least={leastSpan(decimalsIn(value, unit), unit?.perBase)} live={live} width={width - 2} height={height - trendTop - foot} look={look} />
        </div>
      )}
      {sizes.labeled ? (
        <div className="what" data-part="tile-label" style={{ height: sizes.line, fontSize: sizes.label, color: look.quiet, left: edges.side, right: edges.side, top: edges.top }}>
          <span className="el">{label}</span>
          {above && unitText && (picks ? unitMenu({ color: look.unit }) : <span className="nw">{unitText}</span>)}
          {alert}
        </div>
      ) : alert}
      <div className="value" data-part="tile-value" style={{ top: edges.top + sizes.line, bottom: foot, left: edges.side, right: layout.align === 'center' ? edges.side : 0, fontSize: px, color: look.number }}>
        {arc
          ? <Arc text={joined} share={part} longest={longest} color={look.bar} faint={live ? 1 : theme.offline || 1} min={formatG(tile.barFrom, 6)} max={formatG(tile.barTo, 6)} />
          : <span className="num">{joined}{!above && unitText && (picks ? unitMenu(after) : <span className="unit" style={after}>{unitText}</span>)}</span>}
      </div>
      {bar >= 0 && (
        <div className="bar" data-part="tile-bar" style={{ background: look.track, left: edges.side, right: edges.side, ...(sizes.low && { bottom: LOW.foot }) }}>
          {zero > 0 && <i className="zero" style={{ left: `${zero * 100}%`, background: look.zero }} />}
          {Math.abs(bar - zero) * room.width >= 1 && <i style={{ left: `${Math.min(bar, zero) * 100}%`, width: `${Math.abs(bar - zero) * 100}%`, background: look.bar }} />}
        </div>
      )}
    </div>
  )
})
