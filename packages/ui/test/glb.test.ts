/** The GLB reader, on the ADSB models the app has. map/airspace/glb.ts */
import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readGlb } from '../src/map/airspace/glb.ts'

const dir = new URL('../src/map/airspace/models/', import.meta.url)
it('reads every model: a body, closed and within two across, and discs only where something turns', () => {
  const names = readdirSync(dir).filter((n) => n.endsWith('.glb')).map((n) => n.slice(0, -4)).sort()
  expect(names).toEqual(['balloon', 'emergency_surface', 'heavy', 'highly_manuv', 'large', 'light', 'parachute', 'rotocraft', 'service_surface', 'small', 'uav', 'unknown'])
  for (const name of names) {
    const meshes = readGlb(new Uint8Array(readFileSync(new URL(`${name}.glb`, dir))))
    const body = meshes.find((m) => m.name === 'body')!
    expect(body.index.length % 3, name).toBe(0)
    expect(Math.max(...body.index), name).toBeLessThan(body.position.length / 3)
    expect(Math.max(...body.position.map(Math.abs)), name).toBeLessThanOrEqual(1.0001)
    // closed: each edge is had by two faces, once each way
    const edges = new Map<string, number>()
    for (let i = 0; i < body.index.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = body.index[i + k]!, b = body.index[i + ((k + 1) % 3)]!, key = a < b ? `${a} ${b}` : `${b} ${a}`
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1))
    }
    expect([...edges.values()].every((n) => n === 0), name).toBe(true)
    expect(meshes.filter((m) => m.name === 'disc').length, name).toBe({ light: 1, small: 1, uav: 1, rotocraft: 2 }[name] ?? 0)
  }
})
it('refuses what is not a GLB', () => {
  expect(() => readGlb(new Uint8Array(40))).toThrow('Not a GLB file')
})
