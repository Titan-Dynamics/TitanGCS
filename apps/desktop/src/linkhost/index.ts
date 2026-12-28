import { logRejections } from '../shared/errors.ts'
import { portOf, type ConfigureMessage, type FlashingMessage, type ServicesPort } from '../shared/ports.ts'
import { configure } from './config.ts'
import { own, servicesFlash, startLinkHost, stopLinkHost, videoFrom } from './host.ts'

logRejections('link')
own.onFlashing = (flashing) => process.parentPort.postMessage({ flashing } satisfies FlashingMessage)
process.parentPort.on('message', ({ data, ports: [port] }) => {
  if (data && 'flashing' in (data as object)) return servicesFlash((data as FlashingMessage).flashing)
  if (data && 'configure' in (data as object)) return configure((data as ConfigureMessage).configure)
  // without a port it is main's request to end: the links are closed, and their logs
  if (!port) return void stopLinkHost().finally(() => process.exit(0))
  if (data && 'services' in (data as ServicesPort)) return videoFrom(portOf(port))
  const server = startLinkHost(portOf(port))
  port.on('close', () => server.close())
})
