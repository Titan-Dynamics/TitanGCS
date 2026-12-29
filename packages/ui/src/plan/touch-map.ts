import { useEffect, useState } from 'react'
import type { LngLat } from '../map/index.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { chooseCommand } from './cells.tsx'
import { editor, usePlanScreen } from './context.ts'
import { addHere, pickRow } from './edit.ts'
import { useTouchPlan } from './touch-plan.ts'

/** The middle of PLAN's map, as it is moved. */
export function useMiddle(): LngLat | undefined {
  const map = usePlanScreen((s) => s.map)
  const [at, setAt] = useState<LngLat>()
  useEffect(() => {
    if (!map) return
    const move = () => { const c = map.getCenter(); setAt({ lat: c.lat, lng: c.lng }) }
    move()
    map.on('move', move)
    return () => { map.off('move', move) }
  }, [map])
  return at
}
/** Adds at a place, with the command that is chosen while PLAN on touch is adding. */
export async function addPlace(at: LatLng): Promise<void> {
  const before = new Set(editor.rows.map((r) => r.key)), { adding, command } = useTouchPlan.getState()
  await addHere(at)
  const row = adding && editor.rows.find((r) => !before.has(r.key))
  if (!row) return
  if (editor.type === 0 && command !== 'WAYPOINT') await chooseCommand(row.key, command)
  pickRow(row.key)
}
