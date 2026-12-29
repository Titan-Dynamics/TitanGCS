/**
 * Makes packages/services/src/plugins/examples.json from packages/plugins/examples: the plugins the app puts into a new plugins
 * folder, each as its files' text by their names. Run it after changing an example: `corepack pnpm gen:plugins`. A unit test
 * (packages/services/test/plugins.test.ts) fails while the two differ.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const from = join(import.meta.dirname, '../../packages/plugins/examples'), to = join(import.meta.dirname, '../../packages/services/src/plugins/examples.json')
const filesOf = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => join(e.parentPath, e.name).slice(dir.length + 1).replaceAll('\\', '/')).sort()
const examples = Object.fromEntries(readdirSync(from, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort().map((name) => [
  name, Object.fromEntries(filesOf(join(from, name)).map((file) => [file, readFileSync(join(from, name, file), 'utf8')])),
]))
writeFileSync(to, `${JSON.stringify(examples, null, 1)}\n`)
console.log(Object.entries(examples).map(([name, files]) => `${name}: ${Object.keys(files).join(', ')}`).join('\n'))
