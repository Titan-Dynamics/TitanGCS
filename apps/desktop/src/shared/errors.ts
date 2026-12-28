import { errorText, onceAMinute } from '@tgcs/core/util/errors.ts'

/**
 * A promise rejected with nobody to catch it in the link host or the services: to the console, which main writes to the app's
 * log (main/hosts.ts), once a minute at most, so that one rejected on every frame doesn't fill the log. The process goes on, as
 * Electron's does without this. An uncaught exception is left to Node, which ends the process: main starts it again
 * (main/hosts.ts Host) and gives the windows their ports anew. Main's own are main/errors.ts.
 */
export function logRejections(name: string): void {
  const once = onceAMinute()
  process.on('unhandledRejection', (error: unknown) => {
    if (once(errorText(error))) console.error(`Unhandled rejection in the ${name} process`, error)
  })
}
