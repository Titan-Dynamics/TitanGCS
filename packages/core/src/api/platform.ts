import { z } from 'zod'
import { method } from '../rpc/index.ts'

export interface UpdateCheck {
  /** "Running 0.2.0. This is the latest release." */
  running: string
  /** nothing newer is out, of the kind that was asked for; false as well when that is not known */
  latest: boolean
  /** one that can be had */
  offered?: { version: string; dev: boolean; changes: string[]; page: string } | undefined
}
export interface UpdateProgress { text: string; percent: number }

export const platformMethods = {
  /** Asks the release host. Rejects when it can't be reached, or when the build has no address to ask. */
  'update.check': method(z.object({ dev: z.boolean() })).returns<UpdateCheck>(),
  /** Gets the one the last check offered, and checks it. `install` is false when this copy can't replace itself: its folder is shown. */
  'update.download': method(z.object({})).returns<{ install: boolean; file: string }, UpdateProgress>(),
  /** Closes the app, puts the new one in its place and starts it. */
  'update.install': method(z.object({})).returns<void>(),
  /** A vehicle is armed: the screen stays on. */
  'app.stayAwake': method(z.object({ on: z.boolean() })).returns<void>(),
} as const
