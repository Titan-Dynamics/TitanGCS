import type { ServicesConfig } from '@tgcs/core/api/services-config.ts'

/**
 * The settings of the network and the maps, which main sends at the start and as one changes. The link host goes by them too: it
 * gets the ground's heights for vehicles that ask for them, and the map for joined phones.
 */
let now: ServicesConfig = {}
const followers: ((c: ServicesConfig) => void)[] = []
export function configure(c: ServicesConfig): void {
  now = c
  for (const cb of followers) cb(c)
}
/** At once, and with each change. */
export function followConfig(cb: (c: ServicesConfig) => void): void {
  followers.push(cb)
  cb(now)
}
