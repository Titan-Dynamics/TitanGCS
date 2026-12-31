/**
 * Share CoT to TAK: the Cursor on Target output runs while its switch is on, which is kept: it starts with the app until it is
 * turned off. The Cursor on Target window has the switch and where to; Connection shows it, with its Stop, while it is on.
 */
import { create } from 'zustand'
import { inBrowser } from '../../stores/browser.ts'
import { link } from '../../stores/clients.ts'
import { onSettings, readSetting, useSetting } from '../../stores/settings.ts'
import { cotSettingsOf, cotTarget } from './cot-settings.ts'

const COT_SHARE = 'CoT_share', AT_FIRST = false, AGAIN = 5000
const shares = (): boolean => readSetting(COT_SHARE, AT_FIRST)
export const useCotShare = () => useSetting<boolean>(COT_SHARE, AT_FIRST)
/** Why it could not be started, in the main window: it is tried again, as the network may come up after the app. */
const useProblem = create<{ text: string }>(() => ({ text: '' }))
export const useCotProblem = (): string => useProblem((s) => s.text)
let following = false, busy = false, again = false
let retry: ReturnType<typeof setTimeout> | undefined
async function sync(): Promise<void> {
  if (busy) return void (again = true)
  busy = true
  clearTimeout(retry)
  let problem = ''
  try {
    const want = shares()
    const running = (await link.call('output.states', {})).find((s) => s.id === 'cot')?.running === true
    const to = cotTarget(readSetting)
    if (want && !running && typeof to === 'string') problem = to
    else if (want && !running && typeof to !== 'string') await link.call('output.start', { id: 'cot', to, settings: cotSettingsOf(readSetting) })
    else if (!want && running) await link.call('output.stop', { id: 'cot' })
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e)
  } finally {
    busy = false
    useProblem.setState({ text: problem })
    if (again) {
      again = false
      void sync()
    } else if (problem) retry = setTimeout(() => void sync(), AGAIN)
  }
}
/** Once, by the main window. A browser has no way out to a network of TAK's. */
export function followCotShare(): void {
  if (following || inBrowser) return
  following = true
  let on = shares()
  onSettings(() => {
    const now = shares()
    if (now === on) return
    on = now
    void sync()
  })
  link.onAttach(() => void sync())
}
