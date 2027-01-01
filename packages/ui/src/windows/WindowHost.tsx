import { Suspense, useMemo, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { Dialog, RAISE } from '../components/Dialog.tsx'
import { isCancel } from '../components/progress.tsx'
import { toastError } from '../components/toasts.ts'
import { InWindow } from '../components/window-context.ts'
import { idOf, named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop } from '../stores/clients.ts'
import { onProfile, readSetting, writeSetting } from '../stores/settings.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import type { IconName } from '../theme/Icon.tsx'
import { toBar } from '../theme/motion.ts'
import { barKey, moved, readBar, writeBar, type OnBar } from './bar.ts'
import { appWindows, groupIcons, inOwnWindow, popOutWindow, type AppWindow } from './registry.ts'

interface Open { id: string; node: ReactNode; bar: OnBar }
/**
 * The last one of `order` is in front. `bar`: those on the bar at the left, in its order: each that was minimized, until it is closed.
 * `away`: which of the open ones are minimized now; they go on as they are, out of sight. One on the bar that is not open is from when
 * the app was last closed, and is opened once it is asked for.
 */
const useOpen = create<{ open: readonly Open[]; order: readonly string[]; bar: readonly OnBar[]; away: readonly string[] }>(() => ({ open: [], order: [], bar: [], away: [] }))
/** What the bar at the left has (shell/Minimized.tsx), and which of them are seen now. */
export const useBar = (): readonly OnBar[] => useOpen((s) => s.bar)
export function useShown(): ReadonlySet<string> {
  const { open, away } = useOpen()
  return useMemo(() => new Set(open.map((o) => o.id).filter((id) => !away.includes(id))), [open, away])
}
/** Puts back what the bar had when the app was closed, or the profile's, and keeps it from then on. The main window does this, once. */
export function keepBar(): void {
  // but a tool that is no more, or has a button of its own there
  const kept = () => readBar(readSetting(barKey, '')).filter((m) => /[: ]/.test(m.id) || appWindows.some((w) => w.id === m.id && !w.onRail))
  useOpen.setState({ bar: kept() })
  // those that are open stay on it
  onProfile(() => useOpen.setState(({ open, bar }) => {
    const mine = bar.filter((b) => open.some((o) => o.id === b.id))
    return { bar: [...mine, ...kept().filter((k) => !mine.some((m) => m.id === k.id))] }
  }))
  useOpen.subscribe((s, was) => { if (s.bar !== was.bar) writeSetting(barKey, writeBar(s.bar)) })
}
const dialogOf = (id: string) => document.querySelector<HTMLElement>(`[data-window="${CSS.escape(id)}"] dialog`)
/** Where its button on the bar is, or would be while the bar is hidden (shell/Rail.tsx), which stays so. */
function placeOf(id: string): DOMRect | undefined {
  const button = document.querySelector(`[data-place="${CSS.escape(id)}"]`), bar = button?.closest('.rail')
  if (!button || !bar) return
  button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const r = button.getBoundingClientRect(), hidden = Math.min(0, bar.getBoundingClientRect().left)
  return new DOMRect(r.left - hidden, r.top, r.width, r.height)
}
export function minimizeWindow(id: string): void {
  const { open, bar, away } = useOpen.getState(), own = open.find((o) => o.id === id)?.bar
  if (!own || away.includes(id)) return
  // its button is there before it goes to it
  flushSync(() => useOpen.setState({ away: [...away, id], ...(!bar.some((b) => b.id === id) && { bar: [...bar, own] }) }))
  const el = dialogOf(id), place = placeOf(id)
  if (el && place) toBar(el, place, false)
}
/** Its button on the bar, as a system's own: it comes back, to the front where it is behind another, and is minimized where it is there already. */
export function pressWindow(id: string): void {
  const { bar, away, order } = useOpen.getState(), own = bar.find((b) => b.id === id)
  if (!own) return
  if (!isWindowOpen(id)) {
    const failed = (e: unknown) => {
      closeWindow(id)
      toastError(own.title, e)
    }
    // what does not open is no longer there to open
    return void import('./again.ts').then((m) => m.openAgain(own)).then(() => { if (!isWindowOpen(id)) closeWindow(id) }).catch(failed)
  }
  if (away.includes(id)) comeBack(id)
  else if (order.filter((o) => !away.includes(o)).at(-1) === id) minimizeWindow(id)
  else raise(id)
}
const raise = (id: string): void => {
  dialogOf(id)?.dispatchEvent(new Event(RAISE))
  front(id)
}
const comeBack = (id: string): void => out(id, () => useOpen.setState((s) => ({ away: s.away.filter((a) => a !== id) })))
/** Is seen again with `change`, and comes out of its place on the bar. */
function out(id: string, change: () => void): void {
  const place = placeOf(id)
  flushSync(change)
  raise(id)
  const el = dialogOf(id)
  if (el && place) toBar(el, place, true)
}
/** To another place on the bar. */
export const placeWindow = (id: string, to: number): void => useOpen.setState((s) => {
  const from = s.bar.findIndex((b) => b.id === id)
  return from < 0 || from === to ? s : { bar: moved(s.bar, from, to) }
})

const front = (id: string) => useOpen.setState((s) => (s.order.at(-1) === id ? s : { order: [...s.order.filter((o) => o !== id), id] }))
/** after this many the next one opens in the middle again */
const STEPS = 4
/**
 * Shows any window that is not modal, in the middle. One that is open already comes to the front, back into view wherever it
 * was moved to, and out of the bar where it was minimized. `node` is the whole window, a <Dialog modal={false}> with that `step`.
 * On the bar it has `icon`, and `name` where its title does not say which it is; `data` is what it is opened again with (again.ts).
 */
export function showNode(id: string, node: (step: number) => ReactNode, { icon = 'tools', name, data }: { icon?: IconName | undefined; name?: string; data?: unknown } = {}): void {
  const { open, bar, away } = useOpen.getState()
  if (away.includes(id)) return comeBack(id)
  if (open.some((o) => o.id === id)) return raise(id)
  const add = () => useOpen.setState({ open: [...open, { id, node: node(open.length % STEPS), bar: { id, title: name ?? '', icon, ...(data !== undefined && { data }) } }] })
  // on the bar from when the app was last closed
  if (bar.some((b) => b.id === id)) return out(id, add)
  add()
  front(id)
}
export const closeWindow = (id: string): void => useOpen.setState((s) => ({
  open: s.open.filter((o) => o.id !== id), order: s.order.filter((o) => o !== id), away: s.away.filter((a) => a !== id), bar: s.bar.some((b) => b.id === id) ? s.bar.filter((b) => b.id !== id) : s.bar,
}))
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
  else showNode(id, (step) => <Shown w={w} step={step} />, { icon: w.icon ?? (w.tool && groupIcons[w.tool.group]) })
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
  const { open, order, away } = useOpen()
  return open.map((o) => <Held key={o.id} id={o.id} at={order.indexOf(o.id)} away={away.includes(o.id)}>{o.node}</Held>)
}
/** Minimized it is as it was, and neither seen nor reached. */
function Held({ id, at, away, children }: { id: string; at: number; away: boolean; children: ReactNode }) {
  // a window of its own has no bar
  const bar = useMemo(() => (inOwnWindow || appWindows.some((w) => w.id === id && w.onRail) ? undefined : {
    minimize: () => minimizeWindow(id),
    // one that was given a name for the bar keeps it
    named: (title: string) => useOpen.setState((s) => (s.open.some((o) => o.id === id && !o.bar.title) ? { open: s.open.map((o) => (o.id === id ? { ...o, bar: { ...o.bar, title } } : o)) } : s)),
  }), [id])
  return (
    <div data-window={id} {...(away && { 'data-minimized': '', inert: true })} style={{ position: 'fixed', inset: 'auto', zIndex: 10 + at, ...(away && { visibility: 'hidden' }) }} onPointerDownCapture={() => front(id)}>
      <InWindow value={bar}>{children}</InWindow>
    </div>
  )
}
