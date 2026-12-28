import { servicesConfig } from '@tgcs/core/api/services-config.ts'
import type { ConfigureMessage } from '../shared/ports.ts'

interface Told { send(message: ConfigureMessage): void }
/** Every process that uses the network goes by the same settings of it, now and as they change. What it gives tells one that starts again. */
export function configureAll(settings: { get(key: string): string | undefined; onChange(cb: () => void): unknown }, hosts: readonly Told[]): (host: Told) => void {
  const tell = (h: Told) => h.send({ configure: servicesConfig(settings) })
  const all = () => hosts.forEach(tell)
  all()
  settings.onChange(all)
  return tell
}
