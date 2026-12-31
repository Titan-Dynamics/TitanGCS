import { afterEach, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({ init: vi.fn(), register: vi.fn(), capture: vi.fn() }))
vi.mock('posthog-js/dist/module.no-external', () => ({ default: posthog }))
vi.mock('../src/stores/clients.ts', async (original) => ({
  ...(await original<object>()), desktop: { call: () => Promise.resolve({ version: '1.0.0', test: false }), on: () => () => undefined }, link: { call: () => Promise.resolve(), on: () => () => undefined }, onCalls: () => undefined,
}))
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('PostHog’s own $screen is sent at the start and at each change of screen: its Web analytics counts nobody without it', async () => {
  vi.useFakeTimers()
  vi.stubEnv('DEV', false)
  vi.stubGlobal('location', { search: '' })
  const { startStatistics } = await import('../src/analytics/index.ts')
  const { useNavigation } = await import('../src/shell/navigation.ts')
  await startStatistics(true)
  // before the library is there: each still has the screen it was of
  useNavigation.setState({ screen: 'plan' })
  await vi.advanceTimersByTimeAsync(3000)
  await vi.waitFor(() => expect(posthog.capture).toHaveBeenCalled())
  useNavigation.setState({ screen: 'setup' })
  // a page of the same screen is not another screen
  useNavigation.setState({ pages: { setup: 'failsafe' } })
  const sent = posthog.capture.mock.calls as [string, Record<string, unknown>][]
  expect(sent.filter(([name]) => name === '$screen').map(([, props]) => props['$screen_name'])).toEqual(['fly', 'plan', 'setup'])
  expect(sent.map(([name]) => name)).toEqual(expect.arrayContaining(['fly_opened', 'plan_opened', 'setup_opened', 'setup_failsafe_opened']))
  const { before_send } = posthog.init.mock.calls[0]![1] as { before_send: (e: object) => { properties: Record<string, unknown> } }
  expect(before_send({ event: '$screen', properties: { $screen_name: 'fly' } }).properties['$screen_name']).toBe('fly')
  expect(before_send({ event: 'plan_written', properties: {} }).properties['$screen_name']).toBe('setup')
})
