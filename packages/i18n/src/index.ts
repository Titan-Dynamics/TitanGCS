/**
 * The app's texts in the languages it offers. What a screen says in English is its key in strings.json, so a text that is there is
 * translated wherever it stands, and one that is not stays English. `node tools/strings/strings.ts` says which are missing.
 */

/** An English text with its Spanish, French and German, or null where it is the same in all of them. `{0}` is where a value goes. */
export type Strings = Readonly<Record<string, readonly string[] | null>>
export const languages: readonly { code: string; name: string }[] = [
  { code: 'en-US', name: 'English' }, { code: 'es-ES', name: 'Español' }, { code: 'fr', name: 'Français' }, { code: 'de-DE', name: 'Deutsch' },
]
/** The one of `languages` that a culture name means: a system has "de-AT", Titan Planner's setting "Fr". English for any other. */
export function languageOf(tag: string): string {
  const main = (s: string) => s.toLowerCase().split('-')[0]
  return languages.find((l) => main(l.code) === main(tag))?.code ?? 'en-US'
}

const spaces = (s: string): string => s.replace(/\s+/g, ' ').trim()
const VALUE = /\{(\d+)\}/
/** how few letters of its own a text may have for a value in it to be anything: fewer, as in "{0} of {1}", and only numbers will do */
const FEW = 4
interface Pattern { test: RegExp; order: readonly number[]; to: string }

/** One language's texts. */
export class Dictionary {
  readonly #texts = new Map<string, string>()
  /** those with values in them, by the first word they begin with, or '' */
  readonly #patterns = new Map<string, Pattern[]>()
  /** what was asked for: the same texts are drawn again and again */
  readonly #asked = new Map<string, string>()

  /** `which`: the language's place among a text's translations. */
  constructor(strings: Strings, which: number) {
    for (const [english, all] of Object.entries(strings)) {
      const to = all?.[which]
      if (!to) continue
      if (!VALUE.test(english)) {
        this.#texts.set(english, to)
        continue
      }
      const parts = english.split(/\{(\d+)\}/), own = parts.filter((_, i) => i % 2 === 0).join('')
      const value = (own.match(/\p{L}/gu)?.length ?? 0) < FEW ? '([-+\\d][\\d.,:%°\\s]*)' : '(.*?)'
      const test = new RegExp(`^${parts.map((p, i) => (i % 2 ? value : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`, 's')
      const first = /^(\S+) /.exec(parts[0]!)?.[1] ?? ''
      this.#patterns.set(first, [...(this.#patterns.get(first) ?? []), { test, order: parts.filter((_, i) => i % 2 === 1).map(Number), to }])
    }
    // the one with the most words of its own first
    for (const list of this.#patterns.values()) list.sort((a, b) => b.test.source.length - a.test.source.length)
  }
  /** A text as it is in this language, with the space round it; itself where it is not known. */
  get(text: string): string {
    const had = this.#asked.get(text)
    if (had !== undefined) return had
    const key = spaces(text), to = key && (this.#texts.get(key) ?? this.#filled(key))
    const said = to ? `${/^\s*/.exec(text)![0]}${to}${/\s*$/.exec(text)![0]}` : text
    if (this.#asked.size > 5000) this.#asked.clear()
    this.#asked.set(text, said)
    return said
  }
  #filled(key: string): string | undefined {
    for (const first of [/^(\S+) /.exec(key)?.[1], '']) {
      for (const { test, order, to } of (first !== undefined && this.#patterns.get(first)) || []) {
        const found = test.exec(key)
        // a value can be a text too
        if (found) return to.replace(/\{(\d+)\}/g, (_, n) => { const v = found[order.indexOf(Number(n)) + 1] ?? ''; return this.#texts.get(v) ?? v })
      }
    }
    return undefined
  }
}

let now = 'en-US', asked = 0
let dictionary: Dictionary | undefined
const listeners = new Set<() => void>()
export const language = (): string => now
export const onLanguage = (cb: () => void): (() => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
/** Loads a language and tells everyone. The last one asked for wins, whichever is read first. */
export async function setLanguage(tag: string): Promise<void> {
  const code = languageOf(tag), mine = ++asked
  const which = languages.findIndex((l) => l.code === code) - 1
  const strings = which < 0 || code === now ? undefined : ((await import('./strings.json', { with: { type: 'json' } })).default as Strings)
  if (mine !== asked || code === now) return
  dictionary = strings && new Dictionary(strings, which)
  now = code
  for (const cb of [...listeners]) cb()
}
export const t = (english: string): string => dictionary?.get(english) ?? english
