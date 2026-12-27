/** Between Chase and FPV the eye goes straight. map/views.ts straight */
import { expect, it } from 'vitest'
import { eyeOf, straight, type View } from '../src/map/views.ts'

it('takes the eye along the straight line between the two, turning as it goes, and ends at each view', () => {
  // behind a vehicle and over it, looking down at it; then at it, looking level ahead
  const chase: View = { lat: 34, lng: -118, alt: 300, d: 20, bearing: 90, pitch: 70, roll: 0, fov: 50 }
  const fpv: View = { lat: 34, lng: -117.99994, alt: 301, d: 6, bearing: 90, pitch: 90, roll: 5, fov: 70 }
  const [ea, eb] = [eyeOf(chase), eyeOf(fpv)]
  for (const k of [0, 0.25, 0.5, 0.75, 1]) {
    const e = eyeOf(straight(chase, fpv, k))
    expect(e.lat).toBeCloseTo(ea.lat + (eb.lat - ea.lat) * k, 7)
    expect(e.lng).toBeCloseTo(ea.lng + (eb.lng - ea.lng) * k, 7)
    expect(e.alt).toBeCloseTo(ea.alt + (eb.alt - ea.alt) * k, 4)
  }
  expect(straight(chase, fpv, 1)).toMatchObject({ bearing: 90, pitch: 90, roll: 5, fov: 70, d: 6 })
})
