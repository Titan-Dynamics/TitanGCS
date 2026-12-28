/**
 * ADSB's aircraft as models (models/*.glb): a body, and the see-through discs where a propeller or a rotor turns. By the
 * maintainer, made for the app from its outlines (aircraft.ts); the radar keeps those. Each is two long or wide at most, its
 * nose to the north (+y) and up to +z: glTF has its nose to +z and up to +y. The balloon was made on its side, its crown
 * ahead: it is stood up.
 */
import { readGlb, type GlbMesh } from './glb.ts'

export interface AircraftModel { body: GlbMesh; discs: GlbMesh[] }
const files = import.meta.glob<string>('./models/*.glb', { eager: true, query: '?url', import: 'default' })
const models = new Map<string, AircraftModel | 'loading' | 'failed'>()

/** glTF's axes to the map's: x to the left becomes x to the right, z ahead becomes y, y up becomes z */
function turned(m: GlbMesh, upright: boolean): GlbMesh {
  const all = (p: Float32Array): Float32Array => {
    const out = new Float32Array(p.length)
    for (let i = 0; i < p.length; i += 3) {
      const x = -p[i]!, y = p[i + 2]!, z = p[i + 1]!
      // stood up: what was ahead is up, what was up is behind
      out.set(upright ? [x, -z, y] : [x, y, z], i)
    }
    return out
  }
  return { ...m, position: all(m.position), normal: m.normal && all(m.normal) }
}

/** The model of a picture's name; undefined until it has come, and for one there isn't, which has the plain aeroplane's. `loaded`: called once it has come. */
export function aircraftModel(name: string, loaded: () => void): AircraftModel | undefined {
  const own = `./models/${name}.glb`, key = files[own] ? name : 'unknown'
  const have = models.get(key)
  if (have) return typeof have === 'string' ? undefined : have
  models.set(key, 'loading')
  fetch(files[`./models/${key}.glb`]!).then((r) => r.arrayBuffer()).then((data) => {
    const meshes = readGlb(new Uint8Array(data)).map((m) => turned(m, key === 'balloon'))
    const body = meshes.find((m) => m.name === 'body')
    if (!body) throw new Error(`${key}.glb has no body`)
    models.set(key, { body, discs: meshes.filter((m) => m.name === 'disc') })
    loaded()
  }).catch((e: unknown) => {
    models.set(key, 'failed')
    console.warn(`The model ${key} was not loaded`, e)
  })
  return undefined
}
