/**
 * The app's texts against their translations in packages/i18n/src/strings.json. `corepack pnpm strings`
 *
 *     node tools/strings/strings.ts          says which texts have none yet, each with its file; ends with 1 where there are any
 *     node tools/strings/strings.ts --fix    puts the file in order, and takes out what the app does not say any more
 *
 * A line of the file is an English text with its Spanish, French and German: "Write": ["Escribir", "Écrire", "Schreiben"], or
 * null where it stays as it is, as a flight mode's name does. `{0}` is where a value goes, as in the source's `${…}`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findAll } from './find.ts'

const root = join(import.meta.dirname, '../..'), file = join(root, 'packages/i18n/src/strings.json')
type Strings = Record<string, string[] | null>
/** Texts that code puts together, which the source does not have in one piece, and those that do not look like one there (find.ts). */
export const made = ['FLY', 'PLAN', 'SETUP', 'SITL', 'SETTINGS', 'TOOLS', 'LIGHT', 'DARK', 'MORE', '6 mode switches respond correctly', 'Transmitter/ground devices charged']
export const write = (all: Strings): string => `{\n${Object.keys(all).sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : a < b ? -1 : 1)).map((k) => `  ${JSON.stringify(k)}: ${all[k] ? `[${all[k].map((t) => JSON.stringify(t)).join(', ')}]` : 'null'}`).join(',\n')}\n}\n`

if (import.meta.main) {
  const have = JSON.parse(readFileSync(file, 'utf8')) as Strings, said = findAll(root)
  for (const t of made) if (!said.has(t)) said.set(t, 'made by code')
  const missing = [...said].filter(([t]) => !(t in have)), over = Object.keys(have).filter((t) => !said.has(t))
  for (const [t, f] of missing) console.log(`${f}: ${JSON.stringify(t)}`)
  if (process.argv.includes('--fix')) writeFileSync(file, write(Object.fromEntries(Object.entries(have).filter(([t]) => said.has(t)))))
  console.log(`${said.size} texts, ${missing.length} without a translation, ${over.length} ${process.argv.includes('--fix') ? 'taken out' : 'that the app does not say any more'}`)
  process.exitCode = missing.length ? 1 : 0
}
