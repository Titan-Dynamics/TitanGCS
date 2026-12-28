import { firstProfile, SettingsStore, type SettingsFiles } from '@tgcs/core/settings/store.ts'

const prefix = 'tgcs:settings', current = 'tgcs:profile'
const keyOf = (profile: string): string => (profile === firstProfile ? prefix : `${prefix}:${profile}`)

function storageFiles(store: Storage): SettingsFiles {
  return {
    read: (profile) => store.getItem(keyOf(profile)),
    write: (profile, text) => store.setItem(keyOf(profile), text),
    // a copy: the text stays under its own key until the next write
    putAside: (profile, text) => {
      store.setItem(`${keyOf(profile)}.bad`, text)
      return `${keyOf(profile)}.bad`
    },
    backUp: () => undefined,
    remove: (profile) => store.removeItem(keyOf(profile)),
    names: () => Array.from({ length: store.length }, (_, i) => store.key(i)!).flatMap((k) => /^tgcs:settings:(\w+)$/.exec(k)?.[1] ?? []),
    current: () => store.getItem(current),
    setCurrent: (name) => store.setItem(current, name),
  }
}

/**
 * The settings in the browser's local storage: one entry for each profile, and one naming the profile in use. Each change
 * is written with no delay: the browser keeps local storage in memory and puts it on disk in batches of its own, and
 * another tab takes the entry over as it is written, which a delay would make it miss.
 */
export class Settings extends SettingsStore {
  constructor(store: Storage) {
    super(storageFiles(store), { warn: (...line) => console.error(...line) })
  }
  /** Another tab has written `key` to the store; null when it was cleared. */
  changedElsewhere(key: string | null): void {
    if (key === null || key === keyOf(this.profile)) this.reread()
  }
}
