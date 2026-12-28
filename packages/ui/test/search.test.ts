import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { problemUrl } from '../src/help/links.ts'
import { find, score } from '../src/search/find.ts'
import { readRecent, withRecent } from '../src/search/recent.ts'
import { Change } from '../src/search/Search.tsx'

const all = [
  { title: 'RTL_ALTITUDE', detail: 'RTL altitude', words: 'Target altitude above home for RTL mode.' }, { title: 'Set mode RTL', detail: '', words: 'RTL' },
  { title: 'FailSafe', detail: 'SETUP, Hardware', words: 'battery RTL land throttle' }, { title: 'WP_LOITER_RAD', detail: 'Waypoint Loiter Radius', words: 'Defines the distance' }, { title: 'Startle', detail: '', words: '' },
]
const names = (q: string) => find(all, q).map((e) => e.title)
it('puts the name that begins with it first, then those that hold it, then those also known by it', () => {
  expect(names('rtl')).toEqual(['RTL_ALTITUDE', 'Set mode RTL', 'Startle', 'FailSafe'])
})
it('wants every word, in any order, with or without the underscore', () => {
  expect(names('loiter radius')).toEqual(['WP_LOITER_RAD'])
  expect(names('rad loiter wp')).toEqual(['WP_LOITER_RAD'])
  expect(names('wp_loiter')).toEqual(['WP_LOITER_RAD'])
  expect(names('loiter battery')).toEqual([])
  expect(score(all[0]!, '  ')).toBe(0)
})
it('keeps what was last opened, the newest first and each once, and takes a setting that is none for an empty one', () => {
  const two = withRecent(withRecent('', 'window/map-type'), 'setup/failsafe')
  expect(readRecent(two)).toEqual(['setup/failsafe', 'window/map-type'])
  expect(readRecent(withRecent(two, 'window/map-type'))).toEqual(['window/map-type', 'setup/failsafe'])
  let many = ''
  for (let i = 0; i < 30; i++) many = withRecent(many, `param/P${i}`)
  expect(readRecent(many)).toHaveLength(12)
  expect([readRecent('nonsense'), readRecent('{"a":1}'), readRecent('[1,"help/x"]')]).toEqual([[], [], ['help/x']])
})
it('has nothing to write a read-only parameter with, so that Enter can\'t either', () => {
  const editor = (readOnly: boolean) => renderToString(createElement(Change, { name: 'FORMAT_VERSION', value: 120, meta: { readOnly } as never, onDone() {} }))
  expect(editor(true)).not.toMatch(/<input|<button/)
  expect(editor(false)).toMatch(/<input.*<button/)
})
it('a problem report has the details, and is only a page to open', () => {
  const url = new URL(problemUrl('TitanGCS 1.0\nmacOS'))
  expect(url.hostname).toBe('github.com')
  expect(url.searchParams.get('body')).toMatch(/Steps:[^]*TitanGCS 1\.0\nmacOS$/)
})
it('every package the app depends on is among the licenses: run node tools/licenses/generate.ts', () => {
  const root = join(import.meta.dirname, '../../..')
  const listed = new Set((JSON.parse(readFileSync(join(root, 'packages/ui/src/help/licenses.json'), 'utf8')) as { name: string }[]).map((l) => l.name))
  const dirs = [...readdirSync(join(root, 'packages')).map((p) => join(root, 'packages', p)), join(root, 'apps/desktop')]
  const wanted = dirs.flatMap((d) => Object.keys((JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {})).filter((n) => !n.startsWith('@tgcs/'))
  expect(wanted.filter((n) => !listed.has(n))).toEqual([])
})
