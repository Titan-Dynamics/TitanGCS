import { parseSetting } from './text.ts'

/** What changed: each setting's new text, null for one that was taken away. */
export type SettingsChange = Record<string, string | null>
/** The profile there always is; the others are named by the user. */
export const firstProfile = 'Default'

/**
 * Where a store keeps its profiles, each as one text: a file each on the desktop, a storage entry each in a browser. How
 * each is done (an atomic file, a move or a copy) is the backend's.
 */
export interface SettingsFiles {
  /** A profile's text; null where it has none. */
  read(profile: string): string | null
  /** A profile's whole text, in place of what it had. Throws where it can not be kept (a full disk or storage). */
  write(profile: string, text: string): void
  /** Keeps text that could not be read out of the next write's way; says where, for the log. */
  putAside(profile: string, text: string): string
  /** Keeps a copy of a profile as it is, before a reset; may do nothing. */
  backUp(profile: string): void
  remove(profile: string): void
  /** The names of the profiles kept, the first one left out, in any order. */
  names(): string[]
  /** The profile last in use; null where none was named. */
  current(): string | null
  setCurrent(name: string): void
}

export interface SettingsOptions {
  /** Settings a build comes with: the user's own go over them, and a reset puts them back. */
  defaults?: Record<string, string>
  /** The JSON's indent; none by default. */
  indent?: number
  /** Where a profile that is gone, text that could not be read and a write that failed later are told. */
  warn?: (message: string, cause?: unknown) => void
  /**
   * Milliseconds a change waits before its profile is written, so that a burst of changes (a window dragged, a form of
   * many settings) is one write; 0, the default, writes with each change. The values and the listeners have a change at
   * once; only the text kept is behind, by this long at most, and that much is what a crash can lose. A profile saved,
   * loaded or reset, and flush(), write what waits at once.
   */
  delay?: number
}

/**
 * The settings: one flat map of text by key, kept as JSON under the profile in use. Every change is told to each listener
 * with what changed, and written at once or, with a delay, together with the others made in it.
 */
export class SettingsStore {
  readonly #files: SettingsFiles
  readonly #defaults: Readonly<Record<string, string>>
  readonly #indent: number | undefined
  readonly #warn: (message: string, cause?: unknown) => void
  readonly #delay: number
  readonly #listeners = new Set<(changed: SettingsChange) => void>()
  #profile = firstProfile
  #values: Map<string, string>
  /** The profile in use has changes its text does not have yet. */
  #waiting = false
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(files: SettingsFiles, options: SettingsOptions = {}) {
    this.#files = files
    this.#defaults = options.defaults ?? {}
    this.#indent = options.indent
    this.#warn = options.warn ?? (() => undefined)
    this.#delay = options.delay ?? 0
    const name = files.current()
    if (name && name !== firstProfile) {
      if (files.read(name) !== null) this.#profile = name
      else this.#warn(`The settings profile ${name} is gone; ${firstProfile} is used instead`)
    }
    this.#values = new Map(Object.entries({ ...this.#defaults, ...this.#read(this.#profile) }))
  }

  /** A profile's settings; none where it has no text, and none where its text is not JSON, which is put aside. */
  #read(profile: string): Record<string, string> {
    const text = this.#files.read(profile)
    if (text === null) return {}
    try {
      return Object.fromEntries(Object.entries(JSON.parse(text) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'))
    } catch (e) {
      this.#warn(`The settings could not be read; they are kept as ${this.#files.putAside(profile, text)}`, e)
      return {}
    }
  }

  /** Every setting, by key in order. */
  all(): Record<string, string> {
    return Object.fromEntries([...this.#values].sort(([a], [b]) => (a < b ? -1 : 1)))
  }
  get(key: string): string | undefined {
    return this.#values.get(key)
  }
  /** "True" or "False" in any case; `otherwise` where it is neither. */
  bool(key: string, otherwise: boolean): boolean {
    return parseSetting(this.#values.get(key), otherwise)
  }
  /** A whole number, written without spaces; undefined where it is not one. */
  int(key: string): number | undefined {
    const v = this.#values.get(key)
    return v !== undefined && /^-?\d+$/.test(v) ? Number(v) : undefined
  }
  /** Null takes a setting away. Writes (or has it written after the delay), and tells what changed, only where something did. */
  set(values: SettingsChange): void {
    const changed = this.#apply(values)
    if (!changed.length) return
    this.#waiting = true
    if (this.#delay <= 0) this.flush()
    else this.#timer ??= setTimeout(() => this.#written(), this.#delay) // from the first change, not the last: a drag that goes on is still written
    this.#tell(changed)
  }
  /** Writes what waits, at once; nothing where nothing does. Throws where it can not be kept, and it waits still. */
  flush(): void {
    this.#stopTimer()
    if (!this.#waiting) return
    this.#save()
    this.#waiting = false
  }
  /** Returns what stops it. */
  onChange(cb: (changed: SettingsChange) => void): () => void {
    this.#listeners.add(cb)
    return () => this.#listeners.delete(cb)
  }
  /** Takes over the profile in use as something else wrote it (another tab), and tells what changed; writes nothing. */
  reread(): void {
    // what waited is dropped: the other's text is the one in use now
    this.#stopTimer()
    this.#waiting = false
    const next = new Map(Object.entries({ ...this.#defaults, ...this.#read(this.#profile) }))
    const before = this.#values
    this.#values = next
    this.#tell([...[...before.keys()].filter((k) => !next.has(k)).map((k): [string, null] => [k, null]), ...[...next].filter(([k, v]) => before.get(k) !== v)])
  }

  // ---- profiles

  get profile(): string { return this.#profile }
  /** The first profile, then the others by name. */
  profiles(): string[] {
    return [firstProfile, ...this.#files.names().sort((a, b) => a.localeCompare(b))]
  }
  /**
   * Keeps the settings in use under a name, which is the profile in use from then on. Names that differ only in case are
   * one profile (as Windows and macOS take them as one file), under the name as given now; the first one keeps its name.
   */
  saveAs(name: string): void {
    if (!/^[A-Za-z0-9_]{1,20}$/.test(name)) throw new Error('Configuration name can only contain letters (A-Z), numbers (0-9), and underscores.')
    const same = this.profiles().find((p) => p.toLowerCase() === name.toLowerCase())
    const to = same === firstProfile ? firstProfile : name
    this.flush() // what waits goes to the profile it was changed in
    if (same !== undefined && same !== to) this.#files.remove(same)
    this.#use(to)
    this.#save()
  }
  /** Goes over to another profile, with the build's defaults under it, and tells every difference. */
  load(name: string): void {
    if (!this.profiles().includes(name)) throw new Error(`There is no settings profile ${name}`)
    this.flush()
    const next = { ...this.#defaults, ...this.#read(name) }
    const gone: SettingsChange = Object.fromEntries([...this.#values.keys()].filter((k) => !(k in next)).map((k) => [k, null]))
    this.#use(name)
    this.#setNow({ ...gone, ...next })
  }
  /** Every setting of this profile back to the build's default, or none; the profile as it was is backed up first. */
  reset(): void {
    this.flush()
    this.#files.backUp(this.#profile)
    this.#setNow({ ...Object.fromEntries([...this.#values.keys()].map((k) => [k, null])), ...this.#defaults })
  }

  /** Changes the values; returns what did change. */
  #apply(values: SettingsChange): [string, string | null][] {
    const changed = Object.entries(values).filter(([k, v]) => (this.#values.get(k) ?? null) !== v)
    for (const [k, v] of changed) {
      if (v === null) this.#values.delete(k)
      else this.#values.set(k, v)
    }
    return changed
  }
  /** As set, but written before the listeners hear of it, whatever the delay. */
  #setNow(values: SettingsChange): void {
    const changed = this.#apply(values)
    if (!changed.length) return
    this.#waiting = true
    this.flush()
    this.#tell(changed)
  }
  /** The delay is over: a write that fails now has nobody to throw to, so it is told, and waits for the next change or flush. */
  #written(): void {
    this.#timer = undefined
    try {
      this.flush()
    } catch (e) {
      this.#warn('The settings could not be written', e)
    }
  }
  #stopTimer(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
  }
  #use(name: string): void {
    this.#profile = name
    this.#files.setCurrent(name)
  }
  #save(): void {
    this.#files.write(this.#profile, JSON.stringify(this.all(), null, this.#indent))
  }
  #tell(changed: [string, string | null][]): void {
    if (changed.length) for (const cb of this.#listeners) cb(Object.fromEntries(changed))
  }
}
