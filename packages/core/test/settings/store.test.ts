import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstProfile, SettingsStore, type SettingsChange, type SettingsFiles } from '../../src/settings/store.ts'

/** Profiles in memory, with what was done to them. */
class Memory implements SettingsFiles {
  readonly texts = new Map<string, string>()
  readonly aside = new Map<string, string>()
  readonly backups = new Map<string, string>()
  writes = 0
  now: string | null = null
  read = (p: string) => this.texts.get(p) ?? null
  write = (p: string, text: string) => { this.writes++; this.texts.set(p, text) }
  putAside = (p: string, text: string) => { this.aside.set(p, text); return `${p}.bad` }
  backUp = (p: string) => { const t = this.texts.get(p); if (t !== undefined) this.backups.set(p, t) }
  remove = (p: string) => { this.texts.delete(p) }
  names = () => [...this.texts.keys()].filter((p) => p !== firstProfile)
  current = () => this.now
  setCurrent = (name: string) => { this.now = name }
  json = (p: string) => JSON.parse(this.texts.get(p) ?? 'null') as unknown
}

const told = (s: SettingsStore) => {
  const heard: SettingsChange[] = []
  s.onChange((c) => heard.push(c))
  return heard
}

describe('settings store', () => {
  it('writes and tells only what changed, sorted, with null taking a setting away', () => {
    const files = new Memory(), s = new SettingsStore(files), heard = told(s)
    s.set({ b: '2', a: '1' })
    s.set({ a: '1' })
    s.set({ b: null, c: null })
    expect(heard).toEqual([{ b: '2', a: '1' }, { b: null }])
    expect([files.writes, files.texts.get(firstProfile)]).toEqual([2, '{"a":"1"}'])
    expect(new SettingsStore(files).all()).toEqual({ a: '1' })
  })
  it('indents as asked', () => {
    const files = new Memory()
    new SettingsStore(files, { indent: 1 }).set({ a: '1' })
    expect(files.texts.get(firstProfile)).toBe('{\n "a": "1"\n}')
  })
  it('stops telling a listener that is taken off', () => {
    const s = new SettingsStore(new Memory()), heard: unknown[] = []
    const off = s.onChange((c) => heard.push(c))
    off()
    s.set({ a: '1' })
    expect(heard).toEqual([])
  })
  it('reads booleans in any case and whole numbers only', () => {
    const s = new SettingsStore(new Memory())
    s.set({ t: ' TRUE ', f: 'false', x: 'yes', n: '-12', d: '1.5', sp: ' 3' })
    expect([s.bool('t', false), s.bool('f', true), s.bool('x', true), s.bool('none', false)]).toEqual([true, false, true, false])
    expect([s.int('n'), s.int('d'), s.int('sp'), s.int('none')]).toEqual([-12, undefined, undefined, undefined])
  })
  it('keeps text it can not read aside, and drops what is not text', () => {
    const files = new Memory(), warned: string[] = []
    files.texts.set(firstProfile, '{"POIs": "x"')
    files.texts.set('p', '{"a": "1", "n": 2, "o": {}}')
    const s = new SettingsStore(files, { warn: (m) => warned.push(m) })
    expect([s.all(), files.aside.get(firstProfile), warned]).toEqual([{}, '{"POIs": "x"', ['The settings could not be read; they are kept as Default.bad']])
    s.load('p')
    expect(s.all()).toEqual({ a: '1' })
  })
  it('a build\'s defaults are under the user\'s own, and a reset backs up and puts them back', () => {
    const files = new Memory()
    files.texts.set(firstProfile, '{"gcsid":"9","a":"1"}')
    const s = new SettingsStore(files, { defaults: { gcsid: '250', units: 'm' } })
    expect(s.all()).toEqual({ a: '1', gcsid: '9', units: 'm' })
    const heard = told(s)
    s.reset()
    expect([s.all(), heard, files.backups.get(firstProfile)]).toEqual([{ gcsid: '250', units: 'm' }, [{ a: null, gcsid: '250' }], '{"gcsid":"9","a":"1"}'])
    s.reset()
    expect(heard).toHaveLength(1)
  })
  it('rereads the profile in use, telling every difference and writing nothing', () => {
    const files = new Memory(), s = new SettingsStore(files), heard = told(s)
    s.set({ a: '1', b: '2' })
    files.texts.set(firstProfile, '{"b":"3","c":"4"}')
    const writes = files.writes
    s.reread()
    expect([s.all(), heard.at(-1), files.writes]).toEqual([{ b: '3', c: '4' }, { a: null, b: '3', c: '4' }, writes])
  })
})

describe('settings profiles', () => {
  it('saving makes a profile of what is set and goes on with it', () => {
    const files = new Memory(), s = new SettingsStore(files)
    s.set({ units: 'ft' })
    s.saveAs('field_2')
    s.set({ units: 'm', id: '254' })
    expect([s.profile, s.profiles(), files.now]).toEqual(['field_2', ['Default', 'field_2'], 'field_2'])
    expect([files.json(firstProfile), files.json('field_2')]).toEqual([{ units: 'ft' }, { id: '254', units: 'm' }])
    const again = new SettingsStore(files)
    expect([again.profile, again.get('id')]).toEqual(['field_2', '254'])
  })
  it('loading tells every difference, with null for what the other has not, and the defaults under it', () => {
    const files = new Memory(), s = new SettingsStore(files, { defaults: { d: '0' } })
    s.set({ a: '1', b: '2' })
    s.saveAs('other')
    s.set({ a: null, b: '3', c: '4' })
    const heard = told(s)
    s.load('Default')
    expect([heard, s.all(), s.profile, files.now]).toEqual([[{ c: null, a: '1', b: '2' }], { a: '1', b: '2', d: '0' }, 'Default', 'Default'])
    expect(files.json('other')).toEqual({ b: '3', c: '4', d: '0' })
    expect(() => s.load('none')).toThrow('There is no settings profile none')
  })
  it('names: letters, numbers and underscores, at most 20; names that differ in case are one profile under the newer name', () => {
    const files = new Memory(), s = new SettingsStore(files)
    for (const bad of ['', 'a b', '../x', 'a'.repeat(21), 'é']) expect(() => s.saveAs(bad)).toThrow('Configuration name')
    s.saveAs('Field')
    s.saveAs('FIELD')
    expect(s.profiles()).toEqual(['Default', 'FIELD'])
    s.saveAs('default')
    expect([s.profile, files.texts.has('default')]).toEqual(['Default', false])
  })
  it('others are listed by name after the first', () => {
    const files = new Memory()
    for (const p of ['b', 'C', 'a']) files.texts.set(p, '{}')
    expect(new SettingsStore(files).profiles()).toEqual(['Default', 'a', 'b', 'C'])
  })
  it('a profile that is gone: the first one, and it is said', () => {
    const files = new Memory(), warned: string[] = []
    files.texts.set(firstProfile, '{"a":"1"}')
    files.now = 'gone'
    const s = new SettingsStore(files, { warn: (m) => warned.push(m) })
    expect([s.profile, s.get('a'), warned]).toEqual(['Default', '1', ['The settings profile gone is gone; Default is used instead']])
  })
})

describe('settings written after a delay', () => {
  afterEach(() => { vi.useRealTimers() })
  const delayed = (files = new Memory()) => {
    vi.useFakeTimers()
    return { files, s: new SettingsStore(files, { delay: 250 }) }
  }
  it('many changes are one write, a delay after the first, and are read and told at once', () => {
    const { files, s } = delayed(), heard = told(s)
    for (let i = 0; i < 43; i++) s.set({ [`k${i}`]: String(i) })
    expect([s.get('k42'), heard.length, files.writes]).toEqual(['42', 43, 0])
    vi.advanceTimersByTime(250)
    expect([files.writes, Object.keys(files.json(firstProfile) as object).length]).toEqual([1, 43])
    s.set({ k0: 'x' })
    vi.advanceTimersByTime(100)
    s.set({ k1: 'y' }) // a change that goes on does not put the write off
    vi.advanceTimersByTime(150)
    expect([files.writes, files.json(firstProfile)]).toMatchObject([2, { k0: 'x', k1: 'y' }])
    s.flush()
    expect(files.writes).toBe(2)
  })
  it('flush writes what waits at once, and the timer then writes nothing more', () => {
    const { files, s } = delayed()
    s.set({ a: '1' })
    s.flush()
    vi.advanceTimersByTime(1000)
    expect([files.writes, files.json(firstProfile)]).toEqual([1, { a: '1' }])
  })
  it('saving, loading and resetting write what waits to its own profile first', () => {
    const { files, s } = delayed()
    s.set({ a: '1' })
    s.saveAs('p')
    expect([files.json(firstProfile), files.json('p')]).toEqual([{ a: '1' }, { a: '1' }])
    s.set({ a: '2' })
    s.load(firstProfile)
    expect([files.json('p'), s.get('a')]).toEqual([{ a: '2' }, '1'])
    s.set({ b: '3' })
    s.reset()
    expect([files.backups.get(firstProfile), files.json(firstProfile), vi.getTimerCount()]).toEqual(['{"a":"1","b":"3"}', {}, 0])
  })
  it('a write that fails after the delay is told, and done with the next', () => {
    const files = new Memory(), warned: string[] = [], write = files.write
    files.write = () => { throw new Error('disk full') }
    vi.useFakeTimers()
    const s = new SettingsStore(files, { delay: 250, warn: (m) => warned.push(m) })
    s.set({ a: '1' })
    vi.advanceTimersByTime(250)
    expect([warned, s.get('a'), files.texts.size]).toEqual([['The settings could not be written'], '1', 0])
    files.write = write
    s.set({ b: '2' })
    vi.advanceTimersByTime(250)
    expect(files.json(firstProfile)).toEqual({ a: '1', b: '2' })
  })
  it('a flush that fails throws, and what waits stays in its own profile for the next', () => {
    const { files, s } = delayed(), write = files.write
    s.set({ a: '1' })
    files.write = () => { throw new Error('disk full') }
    expect(() => s.saveAs('p')).toThrow('disk full')
    expect([s.profile, s.profiles()]).toEqual([firstProfile, [firstProfile]])
    files.write = write
    s.flush()
    expect(files.json(firstProfile)).toEqual({ a: '1' })
  })
  it('rereading drops what waits: the other\'s text is the one in use', () => {
    const { files, s } = delayed()
    s.set({ a: '1' })
    files.texts.set(firstProfile, '{"b":"2"}')
    s.reread()
    vi.advanceTimersByTime(250)
    expect([s.all(), files.writes]).toEqual([{ b: '2' }, 0])
  })
})
