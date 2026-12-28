import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { HIGH, LOOP, PICTURES, updatePage, WIDE } from '../src/main/update-page.ts'

const root = join(import.meta.dirname, '..'), installer = readFileSync(join(root, 'resources/installer.nsh'), 'utf8')

it('Windows’ installer plays the page as it is now, in its size: scripts/update-film.ts makes the films anew', () => {
  const page = updatePage(PICTURES.map((n) => `data:image/webp;base64,${readFileSync(join(root, 'renderer', `${n}.webp`)).toString('base64')}`))
  const sum = createHash('sha256').update(page).digest('hex')
  const films = [...installer.matchAll(/!insertmacro film (\d+)/g)].map((m) => Number(m[1]))
  expect(films).toEqual([200, 150, 125, 100])
  for (const percent of films) {
    const film = readFileSync(join(root, `resources/update-${percent}.avi`)), head = film.indexOf('avih') + 8
    expect([film.readUInt32LE(head + 32), film.readUInt32LE(head + 36)], `${percent} %`).toEqual([(WIDE * percent) / 100, (HIGH * percent) / 100])
    // in step with Windows' clock, which ticks 64 times a second
    expect(film.readUInt32LE(head + 16)).toBe((LOOP / 1000) * 32)
    expect(film.includes(sum), `update-${percent}.avi is of an older page`).toBe(true)
  }
  expect(installer).toContain(`!insertmacro control SysAnimate32 "" 0x04000000 0 0 ${WIDE} ${HIGH}`)
})
