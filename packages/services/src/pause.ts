/**
 * A turn of the event loop given back between chunks of long log work: the `pause` option of core's log readers.
 * setImmediate is Node's; the browser build defines it in apps/web/src/shims/globals.ts.
 */
export const pause = (): Promise<void> => new Promise<void>((r) => void setImmediate(r))
