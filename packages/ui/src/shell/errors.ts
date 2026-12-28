import { errorText, onceAMinute } from '@tgcs/core/util/errors.ts'

/** What was thrown; and where, when it has no stack to say so. */
function thrown(e: ErrorEvent): string {
  const text = errorText(e.error)
  return e.error instanceof Error || !e.filename ? text : `${text} (${e.filename}:${e.lineno}:${e.colno})`
}

/**
 * An error nobody caught in this window goes to the app's log with its stack, through the console: the desktop app's main
 * writes a window's console there (main/windows.ts), and apps/web the page's (host.ts). Each one once a minute at most: one
 * thrown on every frame would fill the log.
 */
export function catchErrors(win: Window = window): void {
  const once = onceAMinute()
  const caught = (e: Event, text: string) => {
    if (once(text)) console.error(text)
    // the browser's own line goes to the desktop app's log as well: it is kept for the first, which DevTools and the tests see
    else e.preventDefault()
  }
  win.addEventListener('error', (e) => {
    // nothing was thrown: the browser's notice of a ResizeObserver, or another site's script, which says no more. As before.
    if (e.error == null) return
    caught(e, `Uncaught exception: ${thrown(e)}`)
  })
  win.addEventListener('unhandledrejection', (e) => caught(e, `Unhandled rejection: ${errorText(e.reason)}`))
}
