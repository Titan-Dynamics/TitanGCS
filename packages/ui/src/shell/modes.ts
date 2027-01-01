import { useEffect, useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { link } from '../stores/clients.ts'
import { useSetting } from '../stores/settings.ts'
import { useParam, useParams } from '../stores/vehicles.ts'

export interface Mode { id: number; name: string }
/** The parameters of the vehicle's switch: FLTMODE1 to FLTMODE6, and a rover's MODE1 to MODE6. */
export const switchParams = (firmware: string): string => (firmware === 'ArduRover' ? 'MODE' : 'FLTMODE')
/** The modes on the vehicle's switch, in its order, each with the places it has there, 1 to 6: a mode can be at several. */
export function switchPlaces(params: ReadonlyMap<string, Pick<Param, 'value'>>, modes: readonly Mode[], firmware: string): Map<string, number[]> {
  const prefix = switchParams(firmware)
  const found = new Map<string, number[]>()
  for (let i = 1; i <= 6; i++) {
    const value = params.get(prefix + i)?.value
    const mode = value === undefined ? undefined : modes.find((m) => m.id === Math.trunc(value))
    if (mode) found.set(mode.name, [...(found.get(mode.name) ?? []), i])
  }
  return found
}
/** TP ToolStripVehicleState.GetVehicleFltModes: the modes on the vehicle's switch, in order, each once. */
export const configuredModes = (params: ReadonlyMap<string, Pick<Param, 'value'>>, modes: readonly Mode[], firmware: string): string[] => [...switchPlaces(params, modes, firmware).keys()]
/** Whether the configured modes are in the top bar without being docked: on until turned off in its menu (TopBar.tsx) */
const ALL = 'ModeSelectorPinAll'
/**
 * TP ToolbarModes: the configured modes, where `all` are shown, then the person's own pins; pins this vehicle does not have stay
 * saved and do not show.
 */
export function toolbarModes(configured: readonly string[], pinned: readonly string[], modes: readonly Mode[], all = true): { configured: string[]; own: string[] } {
  const has = new Set(modes.map((m) => m.name.toUpperCase()))
  const first = all ? [...new Set(configured.slice(0, 6))] : []
  return { configured: first, own: [...new Set(pinned.filter((p) => has.has(p.toUpperCase()) && !first.includes(p)))] }
}

export function useModes(vehicle: VehicleInfo): Mode[] {
  const [modes, setModes] = useState<Mode[]>([])
  const q = useParam('Q_ENABLE', vehicle.key)?.value // a plane's Q modes come and go with it
  useEffect(() => {
    let stale = false
    link.call('vehicle.modes', { vehicle: vehicle.key }).then((m) => {
      if (!stale) setModes(m)
    }, console.error)
    return () => {
      stale = true
    }
  }, [vehicle.key, vehicle.firmware, q])
  return modes
}
export const useConfiguredModes = (vehicle: VehicleInfo, modes: readonly Mode[]): string[] => configuredModes(useParams(vehicle.key), modes, vehicle.firmware)
export const useSwitchPlaces = (vehicle: VehicleInfo, modes: readonly Mode[]): Map<string, number[]> => switchPlaces(useParams(vehicle.key), modes, vehicle.firmware)

const split = (s: string) => [...new Set(s.split(',').filter((x) => x.trim() !== ''))]
/** A docked mode put before another, or last with none: the list as it is then. One that is not docked, or put before itself, leaves it. */
export function movedPin(list: readonly string[], mode: string, before: string | undefined): string[] {
  if (mode === before || !list.includes(mode)) return [...list]
  const rest = list.filter((m) => m !== mode), at = before === undefined ? -1 : rest.indexOf(before)
  return at < 0 ? [...rest, mode] : [...rest.slice(0, at), mode, ...rest.slice(at)]
}
/**
 * The modes the person docked in the top bar, in the order they were docked, which a drag changes: TP's setting for the mode
 * list, comma-separated names. TP's stars (`ModeSelectorFavorites`, a mode kept near the top of the list) are gone, by the
 * maintainer: the docked ones are at the top.
 */
export function usePins() {
  const [pinned, setPinned] = useSetting('ModeSelectorPinned', ''), [all, showAll] = useSetting(ALL, true)
  const list = split(pinned)
  return {
    pinned: list, all, showAll,
    togglePin: (mode: string) => setPinned((list.includes(mode) ? list.filter((m) => m !== mode) : [...list, mode]).join(',')),
    movePin: (mode: string, before: string | undefined) => setPinned(movedPin(list, mode, before).join(',')),
  }
}
