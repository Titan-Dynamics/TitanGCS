import { sleep } from '@tgcs/core/util/time.ts'

/** node:timers/promises setTimeout: rejects with the signal's reason once it is aborted. */
export const setTimeout = <T>(ms?: number, value?: T, { signal }: { signal?: AbortSignal; ref?: boolean } = {}): Promise<T | undefined> =>
  sleep(ms ?? 0, signal).then(() => value)
