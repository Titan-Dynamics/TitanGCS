import { create } from 'zustand'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { useVehicleList } from '../../stores/index.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { stackKindOf, type StackKind } from './orbit.ts'

export const ORBIT = 'stackedorbit'
interface State {
  center: LatLng | undefined
  ticked: ReadonlySet<VehicleKey>
  /** The window, or the Swarm tab with it, is there: the map shows the circle */
  open: number
}
export const useOrbit = create<State>(() => ({ center: undefined, ticked: new Set(), open: 0 }))
/** The kind of the stack (orbit.ts stackKindOf) */
export function useStackKind(): StackKind | 'none' | undefined {
  const list = useVehicleList(), ticked = useOrbit((s) => s.ticked)
  return stackKindOf(list, ticked)
}
/** The FLY map's menu. Opens the window; nothing is sent. */
export function stackedOrbitHere(at: LatLng): void {
  useOrbit.setState({ center: { lat: at.lat, lng: at.lng } })
  showWindow(ORBIT)
}
