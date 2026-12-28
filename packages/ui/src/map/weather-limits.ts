// What the weather's services allow each address, and how much of it was used. Kept from one start to the next, as they count on.
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
const KEY = 'weather-limits'

/**
 * Open-Meteo's are 600 a minute, 5000 an hour and 10 000 a day (https://open-meteo.com/en/terms), where each place asked for is
 * one; a fifth is left for whoever else is behind the same address. RainViewer's are 100 pictures a minute.
 */
const LIMITS = {
  forecast: [[MINUTE, 480], [HOUR, 4000], [DAY, 8000]],
  radar: [[MINUTE, 100]],
} as const
export type Service = keyof typeof LIMITS
/** `used` is when and how much, `until` when it may be asked again after it refused */
interface Use { used: [number, number][]; until: number }

function read(service: Service, now: number): Use {
  try {
    const kept = (JSON.parse(localStorage.getItem(`${KEY}-${service}`) ?? 'null') ?? {}) as Partial<Use>
    const used = Array.isArray(kept.used) ? kept.used.filter((u) => Array.isArray(u) && Number.isFinite(u[0]) && Number.isFinite(u[1]) && u[0] <= now && now - u[0] < DAY) : []
    // a clock that was set back doesn't keep it waiting
    return { used, until: typeof kept.until === 'number' && kept.until - now <= HOUR ? kept.until : 0 }
  } catch { return { used: [], until: 0 } }
}
function write(service: Service, use: Use): void {
  try { localStorage.setItem(`${KEY}-${service}`, JSON.stringify(use)) } catch { /* it is counted anew */ }
}

/** Whether a service may be asked for so many more now; if so they are counted. */
export function mayAsk(service: Service, count: number, now = Date.now()): boolean {
  const { used, until } = read(service, now), limits = LIMITS[service]
  if (now < until || limits.some(([time, most]) => used.reduce((sum, [at, n]) => (now - at < time ? sum + n : sum), count) > most)) return false
  const longest = limits.at(-1)![0], last = used.at(-1)
  // by the minute, so that a day of them stays short
  if (last && Math.floor(last[0] / MINUTE) === Math.floor(now / MINUTE)) { last[0] = now; last[1] += count } else used.push([now, count])
  write(service, { used: used.filter(([at]) => now - at < longest), until })
  return true
}

/** A service answered 429: it isn't asked for an hour, or a minute if that was the limit. */
export function refused(service: Service, reason = '', now = Date.now()): void {
  write(service, { ...read(service, now), until: now + (service === 'radar' || /minute/i.test(reason) ? MINUTE : HOUR) })
}
