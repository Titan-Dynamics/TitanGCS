import { Suspense, type ReactNode } from 'react'
import { create } from 'zustand'
import { Dialog, RAISE } from '../components/Dialog.tsx'
import { isCancel } from '../components/progress.tsx'
import { toastError } from '../components/toasts.ts'
import { idOf, named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop } from '../stores/clients.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { appWindows, inOwnWindow, popOutWindow, type AppWindow } from './registry.ts'

interface Open { id: string; node: ReactNode }
/** The last one is in front. */
const useOpen = create<{ open: readonly Open[]; order: readonly string[] }>(() => ({ open: [], order: [] }))

const front = (id: string) => useOpen.setState((s) => (s.order.at(-1) === id ? s : { order: [...s.order.filter((o) => o !== id), id] }))
/** after this many the next one opens in the middle again */
const STEPS = 4
/**
 * Shows any window that is not modal, in the middle. One that is open already comes to the front, back into view wherever it
 * was moved to. `node` is the whole window, a <Dialog modal={false}> with that `step`.
 */
export function showNode(id: string, node: (step: number) => ReactNode): void {
  const { open } = useOpen.getState()
  if (!open.some((o) => o.id === id)) {
    useOpen.setState({ open: [...open, { id, node: node(open.length % STEPS) }] })
  } else document.querySelector(`[data-window="${CSS.escape(id)}"] dialog`)?.dispatchEvent(new Event(RAISE))
  front(id)
}
export const closeWindow = (id: string): void => useOpen.setState((s) => ({ open: s.open.filter((o) => o.id !== id), order: s.order.filter((o) => o !== id) }))
export const isWindowOpen = (id: string): boolean => useOpen.getState().open.some((o) => o.id === id)

/** Runs a tool that has no window. What it fails with is said, wherever it was asked for. */
export async function runTool(w: AppWindow): Promise<void> {
  try {
    await w.run?.()
  } catch (e) {
    if (!isCancel(e)) toastError(w.title, e)
  }
}
/** Opens one of the app's windows (windows/registry.ts), or runs the tool that has none. */
export function showWindow(id: string): void {
  const w = appWindows.find((a) => a.id === id)
  if (!w) throw new Error(`There is no window ${id}`)
  track(named(idOf(id), 'tool_opened'))
  if (w.run) void runTool(w)
  // asked for from a window of its own, as from the Tools window once it was moved out: in the app's, not over what asked for it
  else if (inOwnWindow && !inBrowser) desktop.call('window.inMain', { id }).catch(console.error)
  else showNode(id, (step) => <Shown w={w} step={step} />)
}
const Shown = ({ w, step }: { w: AppWindow; step: number }) => (
  <Dialog title={w.title} width={w.width ?? 520} height={w.height} modal={false} step={step} onClose={() => closeWindow(w.id)}
    onPopOut={w.popOut && (() => {
      popOutWindow(w)
      closeWindow(w.id)
    })}>
    <ErrorBoundary name={w.title}><Suspense fallback={null}><w.View /></Suspense></ErrorBoundary>
  </Dialog>
)

export function WindowHost() {
  const { open, order } = useOpen()
  return open.map((o) => (
    <div key={o.id} data-window={o.id} style={{ position: 'fixed', inset: 'auto', zIndex: 10 + order.indexOf(o.id) }} onPointerDownCapture={() => front(o.id)}>{o.node}</div>
  ))
}
