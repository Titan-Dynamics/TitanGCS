/** The vehicles' models: the app's own files, a person's own GLB file, and the two colors. map3d/own-model.ts, map3d/settings.ts */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Texture } from 'three'
import { desktopMethods } from '@tgcs/core/api/desktop.ts'
import { glbModel, MODEL_NAMES, OWN, PRIMARY, SECONDARY } from '@tgcs/core/map3d/model.ts'
import { resolveTheme } from '@tgcs/core/theme/index.ts'
import { typedColor } from '../src/components/ColorField.tsx'
import { readGlb } from '../src/map/airspace/glb.ts'
import { ownModel, shapesOf } from '../src/map3d/own-model.ts'
import { COLOR, COLOR2, hasOwnColors, modelColors, takeThemeColors, toArgb } from '../src/map3d/settings.ts'
import { builtin } from '../src/theme/builtin.ts'

const kept = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/stores/settings.ts', async (original) => ({
  ...(await original<object>()),
  readSetting: (key: string, first: unknown) => (kept.has(key) ? (typeof first === 'number' ? Number(kept.get(key)) : kept.get(key)) : first),
  writeSetting: (key: string, value: unknown) => { if (value === null) kept.delete(key); else kept.set(key, String(value)) },
}))
beforeEach(() => kept.clear())

const file = (name: string) => new Uint8Array(readFileSync(new URL(`../../core/data/models/${name}.glb`, import.meta.url)))
const spans = (points: ArrayLike<number>) => [0, 1, 2].map((axis) => {
  let [least, most] = [Infinity, -Infinity]
  for (let i = axis; i < points.length; i += 3) { least = Math.min(least, points[i]!); most = Math.max(most, points[i]!) }
  return [least, most] as const
})

describe("the app's models", () => {
  it('there is one for each name, with parts in both colors, and a logo that keeps its own', () => {
    for (const name of MODEL_NAMES) {
      const m = glbModel(readGlb(file(name)))
      expect(m.parts.length, name).toBe(m.points.length / 3)
      expect(new Set(m.parts), name).toEqual(new Set([PRIMARY, SECONDARY, OWN]))
      const own = new Set<number>()
      m.parts.forEach((p, i) => { if (p === OWN) own.add(m.colors[i * 3]!) })
      // the logo's light gray, and the near black of the camera of those that have one
      expect([...own].sort((a, b) => b - a), name).toEqual(['helicopter', 'rover', 'boat', 'sub'].includes(name) ? [0xee] : [0xee, 0x11])
      expect(m.discs.length > 0, name).toBe(name === 'helicopter')
      // its rotors are gray and seen through, in every theme
      if (m.discs.length) expect(m.disc.map((v, i) => (i < 3 ? Math.round(v * 255) : v))).toEqual([128, 128, 128, 0.25])
    }
  })
})

describe("a person's own GLB file", () => {
  it('is as large and as turned as the app reads its own, in the colors it has', async () => {
    const own = await ownModel(file('plane')), read = glbModel(readGlb(file('plane')))
    const a = spans(own.body.getAttribute('position').array), b = spans(read.points)
    a.forEach((s, axis) => s.forEach((v, i) => expect(v).toBeCloseTo(b[axis]![i]!, 1)))
    expect(own.looks!.slice(0, 2).map((l) => l.color)).toEqual([[1, 1, 1], [0, 0, 0]])
    expect(own.body.groups.map((g) => g.materialIndex)).toEqual([0, 1, 2, 3])
    expect(own.body.groups.reduce((n, g) => n + g.count, 0)).toBe(read.points.length / 3)
  })
  it('keeps its parts where they are, its pictures and what is seen through', () => {
    const map = Object.assign(new Texture(), { name: 'skin' })
    const skin = new MeshStandardMaterial({ map }), glass = new MeshStandardMaterial({ color: new Color(0.2, 0.4, 0.6), transparent: true, opacity: 0.5 })
    const scene = new Group(), nose = new Mesh(new BoxGeometry(1, 1, 1), skin), dome = new Mesh(new BoxGeometry(1, 1, 1), glass)
    // two meters ahead, and three up
    nose.position.z = 2
    dome.position.y = 3
    scene.add(nose, new Group().add(dome))
    const { body, looks } = shapesOf(scene)
    expect(spans(body.getAttribute('position').array)).toEqual([[-500, 500], [-500, 2500], [-500, 3500]])
    expect(looks).toMatchObject([{ map: { name: 'skin' }, clear: false }, { color: [0.2, 0.4, 0.6], opacity: 0.5, map: undefined, clear: true }])
    expect(body.groups).toEqual([{ start: 0, count: 36, materialIndex: 0 }, { start: 36, count: 36, materialIndex: 1 }])
    expect(() => shapesOf(new Group())).toThrow('nothing to draw')
  })
  it('may be read by the app, as an STL file', () => {
    for (const path of ['C:\\models\\Mine.GLB', '/models/mine.stl']) expect(desktopMethods['file.read'].params.safeParse({ path }).success, path).toBe(true)
  })
  it('is what turns the two colors off, and an STL file is not', () => {
    expect([hasOwnColors('C:\\models\\Mine.GLB'), hasOwnColors('/models/mine.stl'), hasOwnColors('')]).toEqual([true, false, false])
  })
})

describe('the two colors', () => {
  it('are typed as hex, short or long, with or without its #', () => {
    expect(['F00', '#f00', 'ff0000', ' #FF0000 '].map(typedColor)).toEqual(Array(4).fill('#FF0000'))
    expect(['', '#', 'ff00', 'nothing'].map(typedColor)).toEqual(Array(4).fill(undefined))
  })
  const td = resolveTheme('td', builtin).dark, neon = resolveTheme('neon-dusk', builtin).dark
  it("are the theme's in use, whichever that is, until one is picked, and again once a theme is chosen", () => {
    const first = modelColors(td)
    expect(modelColors(neon)).not.toEqual(first)
    kept.set(COLOR, String(toArgb('#123456')))
    kept.set(COLOR2, String(toArgb('#654321')))
    expect(modelColors(neon)).toEqual({ primary: '#123456', secondary: '#654321' })
    takeThemeColors()
    expect(modelColors(td)).toEqual(first)
    expect(kept.size).toBe(0)
  })
})
