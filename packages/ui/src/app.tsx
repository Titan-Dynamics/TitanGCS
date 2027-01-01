import './theme/guard.css'
import { followTak } from './map/tak.tsx'
import { followShared } from './plugins/share.ts'
import { followCotShare } from './windows/outputs/cot-share.ts'
import { followMirrors } from './windows/outputs/mirror-links.ts'
import './theme/tokens.css'
import './theme/base.css'
import './theme/motion.css'
import './theme/glass.css'
// the styles of every component, before those of the screens, so that a class works wherever it is used
import './components/index.ts'
import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { language, onLanguage, setLanguage } from '@tgcs/i18n'
import { DialogHost } from './components/dialogs.tsx'
import { ToastHost } from './components/Toast.tsx'
import { toast } from './components/toasts.ts'
import { TooltipHost } from './components/Tooltip.tsx'
import { startJoysticks } from './joystick/session.ts'
import { preload } from './components/lazy.ts'
import { Search } from './search/register.ts'
import { ErrorBoundary, HostBoundary } from './shell/ErrorBoundary.tsx'
import { PopOut, Shell } from './shell/Shell.tsx'
import { followAutoConnect } from './connection/auto-connect.ts'
import { DemoTour } from './sitl/DemoFlight.tsx'
import { BrowserNotice } from './connection/BrowserNotice.tsx'
import { JoinOffer } from './connection/JoinLaptop.tsx'
import { followJoinLink, ownLinkHost } from './connection/laptop.ts'
import { followShare } from './connection/ShareCard.tsx'
import { followNative } from './connection/native.ts'
import { followRadios } from './connection/radios.ts'
import { followDrops } from './shell/files.ts'
import { startPlatform } from './shell/platform.tsx'
import { mac } from './shell/shortcuts.ts'
import { TouchBar } from './shell/TouchBar.tsx'
import { inBrowser } from './stores/browser.ts'
import type { BrowserHost } from './stores/browser-host.ts'
import { channels, connectPorts, desktop, link, portOf } from './stores/clients.ts'
import { loadOthers } from './stores/after-connect.ts'
import { reopenLinks } from './stores/connect.ts'
import { configureLinkHost } from './stores/host-config.ts'
import { startSpeech } from './speech/speaker.ts'
import { startForm } from './stores/form.ts'
import { loadSettings, onSettings, readSetting } from './stores/settings.ts'
import { startThemes } from './stores/themes.ts'
import { startStatistics } from './analytics/index.ts'
import { followAltAmsl } from './fly/actions/alt-amsl.ts'
import { followLinkHost } from './stores/vehicles.ts'
import { serveScripts } from './fly/scripts/store.ts'
import { VideoHost } from './video/VideoHost.tsx'
import { followVideo } from './video/store.ts'
import { followCameras } from './sitl/camera/index.ts'
import { startPlugins } from './plugins/store.ts'
import { PluginShortcuts } from './plugins/parts.tsx'
import { keepBar, showWindow, WindowHost } from './windows/WindowHost.tsx'
import { followWarnings } from './windows/warnings/follow.ts'
import { followLinkStats } from './windows/link-track.ts'
import { followFlights } from './fly/summary/index.tsx'

/**
 * Starts the interface. `?view=` makes it one pop-out; `?fake=` puts made-up vehicles behind it (stores/fake.ts). In the desktop app
 * its processes are behind it, in a browser `host`; a browser without one gets made-up settings and files, to look at the interface.
 */
export async function mount(root: HTMLElement, host?: BrowserHost): Promise<void> {
  const query = new URLSearchParams(location.search)
  const view = query.get('view')
  const fake = query.get('fake')
  const title = query.get('title')
  if (title) document.title = title

  const fakeDesktop = inBrowser && !host
  const faked: (keyof typeof channels)[] = [...(fake !== null ? ['link' as const] : []), ...(fakeDesktop ? ['desktop' as const] : [])]
  if (faked.length) {
    const { startFakeLink, startFakeDesktop } = await import('./stores/fake.ts')
    const behind = (start: (port: ReturnType<typeof portOf>) => void) => {
      const { port1, port2 } = new MessageChannel()
      start(portOf(port2))
      return portOf(port1)
    }
    if (fake !== null) {
      // three at once, and none of them connected from here: the first one is the one being flown
      if (fake === '3') sessionStorage.setItem('tgcs:selected', 'serial:COM7/1/1')
      const port = behind((p) => startFakeLink(p, fake === '3' ? 3 : fake === '0' ? 0 : 1))
      ownLinkHost(port)
      link.attach(port)
    }
    if (fakeDesktop) desktop.attach(behind(startFakeDesktop))
  }
  host?.connect((name, port) => {
    if (faked.includes(name)) return
    if (name === 'link') ownLinkHost(port)
    channels[name].attach(port)
  })
  if (!host) connectPorts({
    except: faked,
    onRestart(name) {
      if (view !== null) return // the main window says it, and opens the links
      if (name === 'link') reopenLinks()
      else toast({ tone: 'caution', title: 'The services process stopped and was started again' })
    },
  })

  // as TP: the system's language until one is chosen
  const speak = async () => {
    await setLanguage(readSetting('language', '') || navigator.language)
    document.documentElement.lang = language()
  }
  try {
    await loadSettings()
  } catch (e) {
    console.error('The settings could not be read', e)
  }
  if (view === null) startForm()
  await startThemes(view === null)
  await speak().catch((e: unknown) => { console.error('The language could not be read', e) })
  onSettings(() => { speak().catch(console.error) })
  if (view === null) {
    await configureLinkHost()
    startSpeech()
    serveScripts()
    startPlugins()
    loadOthers()
  }
  followLinkHost()
  // one of the app's windows, asked for from a window of its own (the Tools window)
  if (view === null) desktop.on('show', (e) => { showWindow(e.window) })
  if (view === null) {
    followRadios()
    followNative()
    if (inBrowser) followJoinLink()
    else followShare()
    followCotShare()
    followMirrors()
    if (!inBrowser) followTak()
    if (!inBrowser) followShared()
    startJoysticks(true)
    followDrops()
    followAutoConnect()
    followVideo()
    followCameras()
    startPlatform()
    followWarnings()
    followLinkStats()
    followAltAmsl()
    followFlights()
    keepBar()
  }
  startStatistics(view === null).catch((e: unknown) => console.warn('No statistics are sent', e))
  // Enter in a box or a list can close what it is in, which gives the focus back to the button behind, and the same press would
  // then press that one too
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLElement && !e.target.closest('button, a, summary, textarea, form, [contenteditable]')) e.preventDefault()
  })
  createRoot(root).render(
    <InLanguage>{() => <>
      <ErrorBoundary name="TitanGCS" retries>{view === null ? <Shell /> : view === '' ? <Waiting /> : <PopOut view={view} />}</ErrorBoundary>
      {view === null && <HostBoundary id="video"><VideoHost /></HostBoundary>}
      <HostBoundary id="windows"><WindowHost /></HostBoundary>
      {view === null && inBrowser && <HostBoundary id="join"><JoinOffer /></HostBoundary>}
      {view === null && host && <HostBoundary id="notice"><BrowserNotice /></HostBoundary>}
      {view === null && !inBrowser && <HostBoundary id="demo"><DemoTour /></HostBoundary>}
      {view === null && !inBrowser && mac && <HostBoundary id="touch-bar"><TouchBar /></HostBoundary>}
      {view === null && <HostBoundary id="plugins"><PluginShortcuts /></HostBoundary>}
      <HostBoundary id="dialogs"><DialogHost /></HostBoundary>
      <HostBoundary id="toasts"><ToastHost /></HostBoundary>
      <HostBoundary id="tooltips"><TooltipHost /></HostBoundary>
    </>}</InLanguage>,
  )
  // what is typed right after Ctrl+K is lost for as long as its code is still on the way
  if (view === null) preload([Search])
}
/** A window that was made ready before anything was asked for, so that it is there at once (main/windows.ts): it hears what it is to show. */
function Waiting() {
  const [view, setView] = useState(() => new URLSearchParams(location.search).get('view') ?? '')
  useEffect(() => {
    if (!view) desktop.call('window.view', {}).then((given) => {
      // its address says it from now on, as that of any other
      history.replaceState(null, '', `?${new URLSearchParams({ ...given })}`)
      document.title = given.title
      setView(given.view)
    }).catch(console.error)
  }, [view])
  return view ? <PopOut view={view} /> : null
}
/** Everything there is, made anew once another language is chosen: a text is translated as its element is made (jsx/translate.ts). */
function InLanguage({ children }: { children(): ReactNode }) {
  return <Fragment key={useSyncExternalStore(onLanguage, language, language)}>{children()}</Fragment>
}
