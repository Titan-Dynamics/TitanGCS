import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { IconButton } from '../components/Button.tsx'
import { Menu } from '../components/Menu.tsx'
import { Chip, LinkBars } from '../components/Pill.tsx'
import { BLINK_MS } from '../hud/titan/rules.ts'
import { Tag } from '../components/Tag.tsx'
import { cx } from '../components/cx.ts'
import { JoystickChip } from '../joystick/JoystickChip.tsx'
import { LayoutButton } from '../fly/layout/LayoutButton.tsx'
import { MISSION_BAR, MissionProgressBar } from '../fly/MissionProgress.tsx'
import { useSetting } from '../stores/settings.ts'
import { useConnections, useField, useSelectedVehicle, useVehicleList, vehicleName } from '../stores/vehicles.ts'
import { Icon } from '../theme/Icon.tsx'
import { useComings } from '../theme/motion.ts'
import { useShellActions } from './actions.ts'
import { armOrDisarm, setMode } from './commands.ts'
import { GpsChip } from './Gps.tsx'
import { ModeMenu } from './ModeMenu.tsx'
import { switchParams, toolbarModes, useConfiguredModes, useModes, usePins, useSwitchPlaces } from './modes.ts'
import { useReorder } from './reorder.ts'
import { mac, useShortcut } from './shortcuts.ts'

/** The same on every screen. The vehicle's part shows while there is one, as in TP. */
export function TopBar({ panelOpen, onPanel }: { panelOpen: boolean; onPanel(open: boolean): void }) {
  const vehicle = useSelectedVehicle()
  const search = useShellActions((s) => s.search)
  const key = mac ? '⌘K' : 'Ctrl K'
  useShortcut('Ctrl+K', 'Search everything', () => search?.())
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  return (
    <header className="top" data-part="topbar" onContextMenu={(e) => {
      // not for what has a menu of its own, nor for what hangs from the bar
      if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return
      e.preventDefault()
      setMenu({ x: e.clientX, y: e.clientY })
    }}>
      {vehicle && <VehicleState key={vehicle.key} vehicle={vehicle} />}
      <JoystickChip />
      <div className="grow mission-room"><MissionProgressBar /></div>
      {/* the Connection panel would lie over what is arranged */}
      <LayoutButton onPress={() => onPanel(false)} />
      <IconButton icon="search" label={`Search everything, ${key}`} iconSize={20} className="bare" disabled={!search} onClick={search} />
      <ConnectionChip vehicle={vehicle} open={panelOpen} onClick={() => onPanel(!panelOpen)} />
      {menu && <BarMenu at={menu} onClose={() => setMenu(undefined)} />}
    </header>
  )
}
/** The bar's right button: what there is to be in it. */
function BarMenu({ at, onClose }: { at: { x: number; y: number }; onClose(): void }) {
  const [mission, showMission] = useSetting(MISSION_BAR, true), { all, showAll } = usePins()
  return <Menu anchor={at} label="Top bar" entries={[
    { label: 'Mission progress', checked: mission, onSelect: () => showMission(!mission) },
    { label: 'Configured flight modes', checked: all, onSelect: () => showAll(!all) },
  ]} onClose={onClose} />
}

/**
 * A text whose room grows or shrinks to it, and what is after it in the bar with it, rather than all at once: a mode's name is
 * longer or shorter than the last. Its room follows what is in it, the font's coming in too.
 */
function Fitted({ text }: { text: string }) {
  const room = useRef<HTMLSpanElement>(null), inside = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const r = room.current, i = inside.current
    if (!r || !i) return
    // in whole pixels up, of its width as drawn, which offsetWidth rounds down as often as up
    const fit = () => { r.style.width = `${Math.ceil(i.getBoundingClientRect().width)}px` }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(i)
    return () => watch.disconnect()
  }, [])
  return <span ref={room} className="fitted"><span ref={inside}>{text}</span></span>
}

/** A text with the room of the longest it can be, so that what is beside it stays where it is when it changes. */
function Steady({ text, of }: { text: string; of: readonly string[] }) {
  return <span className="steady"><span>{text}</span>{of.map((w) => <i key={w} data-text={w} aria-hidden />)}</span>
}

/** stands between the configured modes and the person's own, in the place of a name */
const DIVIDER = '|'
function VehicleState({ vehicle }: { vehicle: VehicleInfo }) {
  const armed = useField('armed', false, vehicle.key)
  const mode = useField('mode', '', vehicle.key)
  const modes = useModes(vehicle)
  const configured = useConfiguredModes(vehicle, modes), places = useSwitchPlaces(vehicle, modes)
  const pins = usePins()
  const bar = toolbarModes(configured, pins.pinned, modes, pins.all)
  // what comes opens its room in the bar, and what goes closes it (Shell.css .pins)
  const row = useComings([...bar.configured, ...(bar.configured.length > 0 && bar.own.length > 0 ? [DIVIDER] : []), ...bar.own])
  const [list, setList] = useState<Element>()
  // The mode blinks when it changes other than by its own list: a button of the bar, a key, the vehicle's switch or the vehicle
  // itself. The name changes at once all the same
  const picked = useRef<string>(undefined), was = useRef({ key: vehicle.key, mode }), [blinks, setBlinks] = useState(0)
  useEffect(() => {
    const before = was.current
    was.current = { key: vehicle.key, mode }
    if (before.key !== vehicle.key || !before.mode || before.mode === mode) return
    if (picked.current !== mode) setBlinks((n) => n + 1)
    picked.current = undefined
  }, [vehicle.key, mode])
  // The person's own: the right button undocks one, and a drag puts it elsewhere among them. Those of the vehicle's switch
  // are its parameters'
  const [menu, setMenu] = useState<{ x: number; y: number; mode: string }>()
  const reorder = useReorder('x', bar.own, pins.movePin)
  const own = (m: string) => ({
    ...reorder(m),
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      setMenu({ x: e.clientX, y: e.clientY, mode: m })
    },
  })
  return (
    <>
      <Chip data-guard data-coach="arm" className={armed ? 'armed' : 'disarmed'} data-tip={armed ? 'Disarm' : 'Arm'} onClick={() => void armOrDisarm(vehicle.key)}><Steady text={armed ? 'Armed' : 'Disarmed'} of={['Armed', 'Disarmed']} /></Chip>
      <Chip className="mode" data-coach="mode" aria-label={`Flight mode: ${mode || 'unknown'}`} aria-haspopup="dialog" aria-expanded={list !== undefined} onClick={(e) => setList(list ? undefined : e.currentTarget)}><Fitted text={mode || '---'} /><Icon name="down" size={14} />{blinks > 0 && <i key={blinks} className="blink" aria-hidden />}</Chip>
      {list && (
        <ModeMenu anchor={list} modes={modes} configured={configured} places={places} from={switchParams(vehicle.firmware)} current={mode} pins={pins} onClose={() => setList(undefined)} onPick={(m) => {
          setList(undefined)
          picked.current = m
          void setMode(vehicle.key, m)
        }} />
      )}
      {row.length > 0 && (
        <div className={cx('pins', row.every((x) => x.is === 'gone') && 'gone')} role="group" aria-label="Pinned modes">
          {row.map(({ name: m, is }) => m === DIVIDER ? <span key={m} className={cx('div', is)} /> : (
            <button key={m} type="button" className={cx('sg', m === mode && 'sel', is)} aria-pressed={m === mode} onClick={() => void setMode(vehicle.key, m)} {...(is === 'gone' && { inert: true, 'aria-hidden': true })} {...(bar.own.includes(m) && own(m))}><span>{m}</span></button>
          ))}
        </div>
      )}
      {menu && <Menu anchor={menu} label={menu.mode} entries={[{ label: 'Undock', onSelect: () => pins.togglePin(menu.mode) }]} onClose={() => setMenu(undefined)} />}
      <GpsChip vehicle={vehicle.key} />
    </>
  )
}

function ConnectionChip({ vehicle: selected, open, onClick }: { vehicle: VehicleInfo | undefined; open: boolean; onClick(): void }) {
  const links = useConnections(), vehicles = useVehicleList().filter((v) => links.some((l) => l.id === v.linkId))
  const vehicle = vehicles.find((v) => v === selected), stateOf = (v: VehicleInfo) => links.find((l) => l.id === v.linkId)?.state
  // its ID only beside others: autopilots on open links, without a gimbal, camera or CAN node of the same vehicle
  const flying = vehicles.filter((v) => !v.radio && v.compid === 1 && !v.canNode && stateOf(v) === 'open').length
  const lost = vehicle !== undefined && stateOf(vehicle) === 'closed'
  // what comes over the link, and not that it is open: an open link with nothing on it lights none
  const quality = useField('linkqualitygcs', 0, vehicle?.key)
  return (
    <Chip className="conn" data-coach="connection" aria-label={vehicle ? `Connection: ${vehicleName(vehicle)}` : 'Connection'} aria-expanded={open} onClick={onClick}>
      {/* none of it comes any more: as the HUD says LINK LOST, and as often */}
      <LinkBars quality={vehicle && !lost ? quality : 0} {...(vehicle && (lost || quality <= 0) && { flash: BLINK_MS })} />
      {vehicle ? <span className="bb">{vehicleName(vehicle)}</span> : <span className="t2">{vehicles.length ? 'Choose a vehicle' : 'Not connected'}</span>}
      {/* its ID, as on its card, where there are several */}
      {vehicle && flying > 1 && <Tag>{vehicle.sysid}</Tag>}
    </Chip>
  )
}
