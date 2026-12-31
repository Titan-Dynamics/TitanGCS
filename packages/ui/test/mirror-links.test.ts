import { expect, test } from 'vitest'
import { readLinks } from '../src/windows/outputs/mirror-links.ts'

test('the kept links of the Mirror are read back, and what makes no sense is left out', () => {
  const links = [{ to: { kind: 'udpcl', host: '10.0.0.5', port: 14550 }, write: false }, { to: { kind: 'serial', path: 'COM3', baud: 57600 }, write: true }]
  expect(readLinks(JSON.stringify(links))).toEqual(links)
  expect(readLinks(JSON.stringify([null, { to: { kind: 'udp', port: 0 }, write: true }, { to: { kind: 'udp', port: 1 } }, links[0]]))).toEqual([links[0]])
  for (const bad of ['', '{', '{}', '"x"']) expect(readLinks(bad)).toEqual([])
})
