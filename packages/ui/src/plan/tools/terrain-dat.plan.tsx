/** TP Plugins/TerrainMakerPlugin "Make Terrain DAT": ArduPilot terrain files for the marked area, or for what is on the screen. */
import { confirm, isCancel, prompt, showError, showMessage, withProgress } from '../../components/index.ts'
import { services } from '../../stores/index.ts'
import { plan as screen, type PlanExtension } from '../context.ts'
import { useDrawing } from '../drawing.ts'

interface Area { south: number; north: number; west: number; east: number }
/** TP: every degree the area touches, south-west corners from the floor to below the ceiling */
export const degreesOf = (a: Area): { lat: number; lon: number }[] => {
  const out: { lat: number; lon: number }[] = []
  for (let lat = Math.floor(a.south); lat < Math.ceil(a.north); lat++) for (let lon = Math.floor(a.west); lon < Math.ceil(a.east); lon++) out.push({ lat, lon })
  return out
}

async function makeTerrainDat(): Promise<void> {
  const title = 'Terrain DAT'
  const marked = useDrawing.getState().area
  let area: Area | undefined
  if (marked) area = { south: Math.min(marked.a.lat, marked.b.lat), north: Math.max(marked.a.lat, marked.b.lat), west: Math.min(marked.a.lng, marked.b.lng), east: Math.max(marked.a.lng, marked.b.lng) }
  else if (await confirm({ title, text: 'No area defined, use area displayed on screen?', action: 'Yes', cancel: 'No' })) {
    const b = screen().map?.getBounds()
    if (b) area = { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() }
  }
  if (!area) return
  const typed = await prompt({ title: 'SPACING', label: 'Enter the grid spacing in meters (5-100).', value: '30' })
  if (typed === null) return
  // TP int.TryParse
  if (!/^\s*[+-]?\d+\s*$/.test(typed)) return showMessage('ERROR', 'Invalid Number')
  const spacing = Number(typed)
  if (spacing < 5 || spacing > 100) return showMessage('ERROR', 'Spacing must be between 5 and 100 meters')
  const made: string[] = []
  for (const { lat, lon } of degreesOf(area)) {
    let path: string
    try {
      path = await withProgress(`Generate terrain data for Lat ${lat} Lon ${lon}`, (w) => services.call('terrain.makeDat', { lat, lon, spacing }, w), { text: 'Starting...' })
    } catch (e) {
      // cancelled: the rest are not made either, where TP goes on with the next and says each was made
      if (isCancel(e)) break
      return showError(title, e)
    }
    if (path) made.push(path)
  }
  if (made.length) await showMessage(title, `Terrain DAT created:\n${made.join('\n')}`)
}

export const plan: PlanExtension = {
  entries: [{ id: 'terrainDat', label: 'Make Terrain DAT', icon: 'file', in: ['mapTool'], types: [0, 1, 2], run: () => makeTerrainDat() }],
}
