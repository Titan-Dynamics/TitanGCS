import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { roundFloat } from '@tgcs/core/params/param.ts'
import { ParamWriteQueue } from '@tgcs/core/params/queue.ts'
import { showMessage, toast } from '../components/index.ts'
import { link } from '../stores/index.ts'
import { putParam, useVehicles } from '../stores/vehicles.ts'

const queues = new Map<VehicleKey, ParamWriteQueue>()
const reasons = new Map<string, string>()

/** One toast for what was written together, each with its last value. TP MainV2.cs _paramToastTimer. */
let written = new Map<string, string>()
let timer: ReturnType<typeof setTimeout> | undefined
export function sayWritten(name: string, value: number): void {
  written.set(name, `${name} = ${roundFloat(Math.fround(value))}`)
  clearTimeout(timer)
  timer = setTimeout(() => {
    const more = written.size - 10
    toast({ key: 'param-written', tone: 'success', title: written.size === 1 ? 'Parameter written' : 'Parameters written', text: [...[...written.values()].slice(0, 10), ...(more > 0 ? [`and ${more} more`] : [])].join('\n'), duration: 2500 })
    written = new Map()
  }, 250)
}

/**
 * Writes one parameter of the selected vehicle in the background, as TP's ParamWriteQueue does: one at a time, the last of
 * several values for one name, never again by itself. A toast says it was written; a window says what was not.
 * `delay`: wait until nothing has been queued for that many ms.
 */
export async function writeParam(name: string, value: number, { delay = 0, quiet = false, vehicle }: { delay?: number; quiet?: boolean; vehicle?: VehicleKey } = {}): Promise<boolean> {
  const key = vehicle ?? useVehicles.getState().selected
  if (key === undefined) return false
  let queue = queues.get(key)
  if (!queue) {
    queue = new ParamWriteQueue(async (n, v) => {
      const [r] = await link.call('params.write', { vehicle: key, values: [{ name: n, value: v }] })
      if (r?.ok) putParam(key, n, r.value ?? Math.fround(v))
      else reasons.set(`${key} ${n}`, r?.error ?? '')
      return r?.ok ?? false
    })
    queues.set(key, queue)
  }
  const ok = await queue.write(name, value, delay)
  if (ok) {
    if (!quiet) sayWritten(name, value)
  } else {
    const reason = reasons.get(`${key} ${name}`)
    void showMessage('Error', `Set ${name} Failed${reason ? `\n${reason}` : ''}`)
  }
  return ok
}
/** Sends what still waits for its delay: a page that closes does this. */
export const flushParams = (): void => queues.forEach((q) => q.flush())
