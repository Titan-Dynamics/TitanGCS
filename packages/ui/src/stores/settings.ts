import { useCallback, useMemo } from 'react'
import { create } from 'zustand'
import { formatSetting, parseSetting, type SettingValue as Value, type Wide } from '@tgcs/core/settings/text.ts'
import { desktop } from './clients.ts'
import { movedSettings } from './moved-settings.ts'

export { formatSetting, parseSetting }

/** TP's settings as main has them: text under TP's keys. Loaded before the first render. */
const useSettings = create<{ values: Record<string, string> }>(() => ({ values: {} }))

export const readSetting = <T extends Value>(key: string, fallback: T): Wide<T> => parseSetting(useSettings.getState().values[key], fallback)

/** Null removes it. */
export function writeSetting(key: string, value: Value | null): void {
  const text = value === null ? null : formatSetting(value)
  merge({ [key]: text })
  desktop.call('settings.set', { values: { [key]: text } }).catch((e: unknown) => console.error(`Setting ${key} was not saved`, e))
}
/** A setting under TP's key, and its setter. Every window sees a change. */
export function useSetting<T extends Value>(key: string, fallback: T): [Wide<T>, (value: Wide<T> | null) => void] {
  const value = useSettings((s) => parseSetting(s.values[key], fallback))
  return [value, useCallback((v: Wide<T> | null) => writeSetting(key, v), [key])]
}

function merge(changed: Record<string, string | null>): void {
  useSettings.setState((s) => {
    const values = { ...s.values }
    for (const [k, v] of Object.entries(changed)) {
      if (v === null) delete values[k]
      else values[k] = v
    }
    return { values }
  })
}
export async function loadSettings(): Promise<void> {
  desktop.on('settings', merge)
  const values = await desktop.call('settings.all', {})
  useSettings.setState({ values })
  for (const [key, value] of Object.entries(movedSettings(values))) writeSetting(key, value)
}
export const onSettings = (cb: () => void): (() => void) => useSettings.subscribe(cb)
const again = new Set<() => void>()
/** For what reads its settings once, as it starts: `cb` reads them again as another profile is loaded. */
export const onProfile = (cb: () => void): void => { again.add(cb) }
export async function loadProfile(name: string): Promise<void> {
  // each setting that differs has come by the time this is answered
  await desktop.call('profiles.load', { name })
  for (const cb of again) cb()
}
export const settingsFrom = (prefix: string): Record<string, string> => Object.fromEntries(Object.entries(useSettings.getState().values).filter(([k]) => k.startsWith(prefix)))
/** Every setting whose key starts with `prefix`: TP keeps some lists as a setting for each entry. */
export function useSettingsFrom(prefix: string): Readonly<Record<string, string>> {
  const values = useSettings((s) => s.values)
  const text = JSON.stringify(Object.entries(values).filter(([k]) => k.startsWith(prefix)))
  return useMemo(() => Object.fromEntries(JSON.parse(text) as [string, string][]), [text])
}
