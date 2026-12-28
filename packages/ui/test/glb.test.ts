/** The GLB reader, on the ADSB models the app has. map/airspace/glb.ts */
import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readGlb } from '../src/map/airspace/glb.ts'

const dir = new URL('../src/map/airspace/models/', import.meta.url)
it('reads every model: a body, closed and within two across, and discs only where something turns', () => {
  const names = readdirSync(dir).filter((n) => n.endsWith('.glb')).map((n) => n.slice(0, -4)).sort()
  expect(names).toEqual(['airship', 'balloon', 'business_jet', 'chinook', 'cluster_obstacle', 'emergency_surface', 'glider', 'hang_glider', 'heavy', 'high_vortex_large',
    'highly_manuv', 'large', 'light', 'line_obstacle', 'military_transport', 'parachute', 'point_obstacle', 'powered_parachute', 'regional_turboprop', 'rotocraft',
    'service_surface', 'small', 'space', 'twin_piston', 'twin_turboprop', 'uav', 'ultralight', 'unknown', 'widebody_twin'])
  for (const name of names) {
    const meshes = readGlb(new Uint8Array(readFileSync(new URL(`${name}.glb`, dir))))
    const body = meshes.find((m) => m.name === 'body')!
    expect(body.index.length % 3, name).toBe(0)
    expect(Math.max(...body.index), name).toBeLessThan(body.position.length / 3)
    expect(Math.max(...body.position.map(Math.abs)), name).toBeLessThanOrEqual(1.0001)
    // the way each corner faces, which it is lit by
    expect(body.normal?.length, name).toBe(body.position.length)
    expect(body.normal!.every((_, i, n) => i % 3 !== 0 || Math.abs(Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) - 1) < 0.01), name).toBe(true)
    // closed: each edge is had by two faces, once each way
    const edges = new Map<string, number>(), places = new Map<string, number>()
    const placeOf = (i: number) => { const key = [0, 1, 2].map((k) => body.position[i * 3 + k]! + 0).join(' '); if (!places.has(key)) places.set(key, places.size); return places.get(key)! }
    for (let i = 0; i < body.index.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = placeOf(body.index[i + k]!), b = placeOf(body.index[i + ((k + 1) % 3)]!), key = a < b ? `${a} ${b}` : `${b} ${a}`
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1))
    }
    expect([...edges.values()].every((n) => n === 0), name).toBe(true)
    expect(meshes.filter((m) => m.name === 'disc').length, name).toBe({ light: 1, small: 1, uav: 1, rotocraft: 2, chinook: 2, military_transport: 4, powered_parachute: 1, regional_turboprop: 2, twin_piston: 2, twin_turboprop: 2, ultralight: 1 }[name] ?? 0)
  }
})
it('refuses what is not a GLB', () => {
  expect(() => readGlb(new Uint8Array(40))).toThrow('Not a GLB file')
})
