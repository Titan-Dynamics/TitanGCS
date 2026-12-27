import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { convert } from '../../../tools/resx-to-json/resx-to-json.ts'
import { write } from '../../../tools/strings/strings.ts'
import { Dictionary, language, languageOf, onLanguage, setLanguage, t, type Strings } from '../src/index.ts'

afterEach(() => setLanguage('en-US'))
const text = readFileSync(join(import.meta.dirname, '../src/strings.json'), 'utf8'), strings = JSON.parse(text) as Strings

it('finds a text as a screen writes it, with the space round it, and leaves what it does not know', () => {
  const d = new Dictionary({ Save: ['Guardar', 'Enregistrer', 'Speichern'], 'Connect to a vehicle, or': ['a', 'b', 'Fahrzeug verbinden oder'], RTL: null }, 2)
  expect(['Save', ' Save\n', 'Connect to a vehicle, or ', 'RTL', 'save', '', '  '].map((s) => d.get(s))).toEqual(['Speichern', ' Speichern\n', 'Fahrzeug verbinden oder ', 'RTL', 'save', '', '  '])
  // a text over two lines of the source
  expect(d.get('Connect to a\n  vehicle, or')).toBe('Fahrzeug verbinden oder')
})
it('puts a text’s values where the language has them, a value that is a text too', () => {
  const d = new Dictionary({
    '{0} of {1} photos': ['', '', '{0} von {1} Fotos'], '{0} photo': ['', '', '{0} Foto'], 'Write {0} to {1}?': ['', '', '{0} nach {1} schreiben?'], 'the mission': ['', '', 'die Mission'],
    'Set {0} (1.5 mm)': ['', '', '{0} setzen (1,5 mm)'], '{0} of {1}': ['', '', '{0} von {1}'], 'Then: {0}.{1}': ['', '', 'Dann: {0}.{1}'],
  }, 2)
  expect(['3 of 12 photos', '1 photo', 'Write the mission to flight.txt?', 'Set A+B (1.5 mm)', 'Set A (1x5 mm)', 'Then: RTL.'].map((s) => d.get(s))).toEqual(['3 von 12 Fotos', '1 Foto', 'die Mission nach flight.txt schreiben?', 'A+B setzen (1,5 mm)', 'Set A (1x5 mm)', 'Dann: RTL.'])
  // with hardly a word of its own it is about numbers, or it would be found in any sentence
  expect([d.get('3 of 7'), d.get('Loss of GPS')]).toEqual(['3 von 7', 'Loss of GPS'])
})
it('changes at once, the last choice wins, and English is as it was', async () => {
  let told = 0
  const off = onLanguage(() => told++)
  await Promise.all([setLanguage('de-DE'), setLanguage('fr')])
  expect([language(), t('Connect'), told]).toEqual(['fr', 'Connecter', 1])
  await setLanguage('es-ES')
  expect(t('Connect')).toBe('Conectar')
  // a system's own name for a language, and one that is none of the four
  expect([languageOf('de-AT'), languageOf('ko-KR')]).toEqual(['de-DE', 'en-US'])
  await setLanguage('ja-JP')
  expect([language(), t('Connect'), told]).toEqual(['en-US', 'Connect', 3])
  off()
})
it('has every text in all three languages, with its values, and in order', () => {
  const values = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join()
  for (const [english, all] of Object.entries(strings)) {
    if (!all) continue
    expect(all.length, english).toBe(3)
    for (const to of all) expect([to.trim() === '', values(to)], `${english} -> ${to}`).toEqual([false, values(english)])
  }
  // one line a text, so that two people's changes meet in few places: `corepack pnpm strings --fix`
  expect(text).toBe(write(strings as Record<string, string[] | null>))
})
it('reads the forms: the most used word, not what belongs to another text, {0} kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'resx-'))
  const form = (name: string, all: Record<string, string>) => writeFileSync(join(dir, `${name}.resx`), `<root>${Object.entries(all).map(([k, v]) => `<data name="${k}" xml:space="preserve"><value>${v}</value></data>`).join('')}<data name="a.Size" type="System.Drawing.Size, System.Drawing"><value>1, 2</value></data></root>`)
  try {
    mkdirSync(join(dir, 'obj'))
    for (const [i, word] of ['Kalibrierung', 'Kalibrierung', 'Eichung'].entries()) {
      form(`F${i}`, { 'b.Text': '&amp;Calibration', 'm.Text': 'Loiter' })
      form(`F${i}.de-DE`, { 'b.Text': word, 'm.Text': 'Manuell' })
    }
    form('G', { 's.Text': 'Status', 'n.Text': 'Wrote {0} of {1}', 'o.Text': 'Read {0}' })
    form('G.de', { 's.Text': 'Kalibrierung', 'n.Text': '{0} von {1} geschrieben', 'o.Text': 'Gelesen' })
    expect(Object.fromEntries(convert(dir))).toEqual({ 'de-DE': { texts: { Calibration: 'Kalibrierung', 'Wrote {0} of {1}': '{0} von {1} geschrieben' }, keys: { 'F2.b': 'Eichung' } } })
  } finally { rmSync(dir, { recursive: true }) }
})
