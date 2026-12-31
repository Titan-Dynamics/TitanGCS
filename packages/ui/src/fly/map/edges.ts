/** What FLY's map and what floats over it know of each other: the layout says what covers the map, and the map how wide its controls are. */
import { create } from 'zustand'
import type { Box } from '../layout/model.ts'

export const useMapEdges = create<{
  /** by who says so, on the map */
  covers: Readonly<Record<string, readonly Box[]>>
  /** from the button that brings the map back to its settings, in px */
  controls: number | undefined
}>(() => ({ covers: {}, controls: undefined }))

export function coverMap(by: string, boxes: readonly Box[]): void {
  const { covers } = useMapEdges.getState()
  if (JSON.stringify(covers[by] ?? []) !== JSON.stringify(boxes)) useMapEdges.setState({ covers: { ...covers, [by]: boxes } })
}
