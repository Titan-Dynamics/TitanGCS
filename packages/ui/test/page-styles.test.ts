/** A page's styles stay loaded once it has been open: one named as another screen's part would change that part from then on. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { expect, test } from 'vitest'

const src = join(import.meta.dirname, '../src')
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => f.split(sep).join('/'))
const text = (f: string) => readFileSync(join(src, f), 'utf8')

/** The classes a stylesheet lays out wherever they are: `.tools{display:flex}`, not `.win .tools{…}`. */
function laidOut(css: string): string[] {
  const rules = css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)
  return [...rules].filter(([, , body]) => /(^|;)\s*(display|position)\s*:/.test(body!)).flatMap(([, selector]) => selector!.split(',').flatMap((s) => /^\s*\.([\w-]+)\s*$/.exec(s)?.[1] ?? []))
}
/** The classes an element is given: every word in the strings of its className. */
function given(tsx: string): Set<string> {
  const names = [...tsx.matchAll(/className=(?:"([^"]*)"|\{([^\n]*?)\}(?=[\s/>]))/g)]
  return new Set(names.flatMap(([, plain, code]) => [plain ?? '', ...(code ?? '').matchAll(/'([^']*)'|"([^"]*)"/g)].flatMap((s) => (typeof s === 'string' ? s : s[1] ?? s[2] ?? '').split(/\s+/))))
}

test.each(['setup', 'config', 'tools'])('the styles of %s are of its own parts alone', (area) => {
  const mine = new Set(files.filter((f) => f.startsWith(`${area}/`) && f.endsWith('.css')).flatMap((f) => laidOut(text(f))))
  expect(mine.size).toBeGreaterThan(0)
  const others = files.filter((f) => f.endsWith('.tsx') && !/^(setup|config)\//.test(f) && !f.startsWith(`${area}/`))
  expect(others.flatMap((f) => [...given(text(f))].filter((name) => mine.has(name)).map((name) => `${f}: ${name}`))).toEqual([])
})
