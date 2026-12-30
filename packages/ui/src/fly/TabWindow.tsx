import { Suspense } from 'react'
import { Dialog } from '../components/Dialog.tsx'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { desktop } from '../stores/clients.ts'
import { closeWindow, showNode } from '../windows/WindowHost.tsx'
import { byId, own } from './pages.tsx'
import { tabIcons } from './tabs.tsx'

const SIZE = { width: 620, height: 520 }
/** Shows a tab in a window of the page, by the maintainer: where the layout has no tabs. It can still be moved out to one of its own. */
export function showTab(id: string): void {
  const tab = byId.get(id), window = `tab:${id}`
  if (!tab) return
  const { label, View } = tab
  // a plugin's has none of its own
  const out = own.has(id) && (() => {
    desktop.call('window.popOut', { view: `fly:${id}`, title: label, ...SIZE }).catch(console.error)
    closeWindow(window)
  })
  showNode(window, (step) => (
    <Dialog title={label} {...SIZE} modal={false} step={step} onClose={() => closeWindow(window)} {...(out && { onPopOut: out })}>
      <div className="page"><ErrorBoundary name={label}><Suspense fallback={null}><View /></Suspense></ErrorBoundary></div>
    </Dialog>
  ), { icon: tabIcons[id] })
}
