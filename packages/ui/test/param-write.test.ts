/** What a parameter is for the interface once the vehicle has answered its write, before the link host tells of the change. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import * as dialogs from '../src/components/dialogs.tsx'
import { useToasts } from '../src/components/toasts.ts'
import { writeParam } from '../src/params/write.ts'
import { link } from '../src/stores/clients.ts'
import { readParam, useParamStore, useVehicles } from '../src/stores/vehicles.ts'

vi.mock('../src/components/dialogs.tsx', async (real) => ({ ...(await real<object>()), showMessage: vi.fn(() => Promise.resolve()) }))
const A = 'La/1/1'
let takes = true
beforeEach(() => {
  vi.useFakeTimers()
  takes = true
  useToasts.setState({ toasts: [] })
  useVehicles.setState({ selected: A, vehicles: { [A]: { key: A, sysid: 1 } as VehicleInfo } })
  useParamStore.setState({ params: { [A]: new Map([['SERVO5_TRIM', { name: 'SERVO5_TRIM', value: 1500, type: 4 }]]) } } as never)
  vi.spyOn(link, 'call').mockImplementation((async (_: string, p: { values: { name: string; value: number }[] }) =>
    p.values.map((v) => (takes ? { ...v, ok: true } : { name: v.name, ok: false, error: 'No answer' }))) as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('it has the new value as soon as it is confirmed', async () => {
  expect(await writeParam('SERVO5_TRIM', 1510)).toBe(true)
  expect(readParam('SERVO5_TRIM')?.value).toBe(1510)
})
it('it keeps the old one where it is refused, and that is said', async () => {
  takes = false
  expect(await writeParam('SERVO5_TRIM', 1510)).toBe(false)
  expect(readParam('SERVO5_TRIM')?.value).toBe(1500)
  expect(dialogs.showMessage).toHaveBeenCalledWith('Error', 'Set SERVO5_TRIM Failed\nNo answer')
})
it('the toast names it once, with its last value', async () => {
  await writeParam('SERVO5_TRIM', 1510)
  await writeParam('SERVO5_TRIM', 1520)
  await vi.advanceTimersByTimeAsync(300)
  expect(useToasts.getState().toasts.map((t) => [t.title, t.text])).toEqual([['Parameter written', 'SERVO5_TRIM = 1520']])
})
