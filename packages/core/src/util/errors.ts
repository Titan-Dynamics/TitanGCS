/** An error nobody caught, as the app's processes and windows write it to the app's log. */

const minute = 60_000

/** What was thrown, as text: an Error's name and message, then its stack; V8 begins the stack with them, Firefox and Safari don't. */
export function errorText(error: unknown): string {
  if (typeof error === 'string') return error
  if (!(error instanceof Error)) {
    try {
      return JSON.stringify(error) ?? String(error)
    } catch {
      return Object.prototype.toString.call(error) // one that refers to itself, or a BigInt
    }
  }
  const head = String(error), stack = error.stack ?? ''
  return stack.startsWith(head) ? stack : stack ? `${head}\n${stack}` : head
}

/**
 * Whether a text is to be written: each one once a minute at most, so that an error thrown on every frame or every tick doesn't
 * fill the log. One that hasn't been written for a minute is forgotten.
 */
export function onceAMinute(now: () => number = () => Date.now()): (text: string) => boolean {
  const written = new Map<string, number>()
  return (text) => {
    const t = now()
    if (t - (written.get(text) ?? -Infinity) < minute) return false
    for (const [k, at] of written) if (t - at >= minute) written.delete(k)
    written.set(text, t)
    return true
  }
}
