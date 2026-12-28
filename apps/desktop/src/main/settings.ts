import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { firstProfile, SettingsStore, type SettingsFiles } from '@tgcs/core/settings/store.ts'

export { parseConfigXml as parseTpConfig } from '@tgcs/core/settings/config-xml.ts'

/** Each profile a file of its own beside the first one, settings_<name>.json, and profile.txt naming the one in use. */
class Files implements SettingsFiles {
  readonly #first: string
  constructor(first: string) { this.#first = first }

  get #dir(): string { return dirname(this.#first) }
  get #profileFile(): string { return join(this.#dir, 'profile.txt') }
  #file(profile: string): string {
    return profile === firstProfile ? this.#first : join(this.#dir, `settings_${profile}.json`)
  }

  read(profile: string): string | null {
    try {
      return readFileSync(this.#file(profile), 'utf8')
    } catch {
      return null // first start
    }
  }
  /** A whole new file put in the old one's place, so a crash or a full disk leaves one or the other. */
  write(profile: string, text: string): void {
    const file = this.#file(profile)
    const temp = `${file}.tmp`
    mkdirSync(dirname(file), { recursive: true })
    const fd = openSync(temp, 'w')
    try {
      writeSync(fd, text)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, file)
  }
  /** Moved to .bad, so that what is in it (POIs) is not written over. */
  putAside(profile: string): string {
    const file = this.#file(profile)
    renameSync(file, `${file}.bad`)
    return `${file}.bad`
  }
  backUp(profile: string): void {
    const file = this.#file(profile)
    if (existsSync(file)) copyFileSync(file, `${file}.bak`)
  }
  remove(profile: string): void { rmSync(this.#file(profile), { force: true }) }
  names(): string[] { return readdirSync(this.#dir).flatMap((f) => /^settings_(\w+)\.json$/.exec(f)?.[1] ?? []) }
  current(): string | null {
    try {
      return readFileSync(this.#profileFile, 'utf8').trim() || null
    } catch {
      return null
    }
  }
  setCurrent(name: string): void {
    mkdirSync(this.#dir, { recursive: true })
    writeFileSync(this.#profileFile, name)
  }
}

/**
 * How long a change waits to be written. Each write is the whole file, synced to the disk on main's thread, which also
 * answers the maps' tiles; a burst of changes (the survey's 40 or so, a window dragged) is one write this way. A crash
 * loses at most this long's changes; quitting does not (below).
 */
const writeDelay = 250

/** Every store made, so that what waits in them is written as the process ends. */
const made = new Set<Settings>()
// Electron emits exit as app.quit() ends, after will-quit and the hosts' stopping it waits for. app.exit() emits none, nor
// process.exit(), which in main is app.exit(): both are used only where the app fails to start or fails under test. A
// session Windows ends, and a kill (Ctrl+C in a Windows console), lose what waits, as a crash does
function flushAtExit(): void {
  for (const s of made) {
    try {
      s.flush()
    } catch (e) {
      console.error('The settings could not be written', e)
    }
  }
}

/** The settings in files beside `file`, the first profile's, as JSON indented by one. */
export class Settings extends SettingsStore {
  /** `defaults`: settings a build comes with, its custom.config.xml; the user's own go over them */
  constructor(file: string, defaults: Record<string, string> = {}) {
    super(new Files(file), { defaults, indent: 1, delay: writeDelay, warn: (...line) => console.error(...line) })
    if (!made.size) process.once('exit', flushAtExit)
    made.add(this)
  }
}
