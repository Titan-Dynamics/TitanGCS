import { describe, expect, it } from 'vitest'
import { pause } from '../src/pause.ts'

describe('pause', () => {
  it('lets what waits for the event loop run first', async () => {
    const order: string[] = []
    setImmediate(() => order.push('immediate'))
    void Promise.resolve().then(() => order.push('microtask'))
    await pause()
    order.push('after')
    expect(order).toEqual(['microtask', 'immediate', 'after'])
  })
})
