/** What floats over FLY's map, as the layout says it: the map's own parts go out of its way (Corners.tsx). */
import { create } from 'zustand'
import type { Box } from '../layout/model.ts'

export const useMapEdges = create<{
  /** by who says so, on the map */
  covers: Readonly<Record<string, readonly Box[]>>
}>(() => ({ covers: {} }))

export function coverMap(by: string, boxes: readonly Box[]): void {
  const { covers } = useMapEdges.getState()
  if (JSON.stringify(covers[by] ?? []) !== JSON.stringify(boxes)) useMapEdges.setState({ covers: { ...covers, [by]: boxes } })
}
