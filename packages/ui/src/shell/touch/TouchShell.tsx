import './touch-shell.css'
import { Suspense, useEffect, useRef, type ReactNode } from 'react'
import { ConnectionPanel } from '../../connection/ConnectionPanel.tsx'
import { cx, Icon, IconButton, ProgressBar, Slide, type IconName } from '../../components/index.ts'
import { useParamDownload } from '../../stores/after-connect.ts'
import { useForm } from '../../stores/form.ts'
import { writeSetting } from '../../stores/settings.ts'
import { modeKey } from '../../stores/themes.ts'
import { driven, useField, useSelectedVehicle, useVehicles } from '../../stores/vehicles.ts'
import { useLook } from '../../theme/theme.ts'
import { appWindows } from '../../windows/registry.ts'
import { ErrorBoundary, PartBoundary } from '../ErrorBoundary.tsx'
import { navigate, screenButton, useNavigation, type Screen } from '../navigation.ts'
import { ArmSheet, ModeSheet } from './sheets.tsx'
import { More } from './More.tsx'
import { followTouch, useTouchState } from './state.ts'
import { TouchBar } from './TouchBar.tsx'
import { inBrowser } from '../../stores/browser.ts'

/** The frame on a phone and a tablet: the state at the top, the screens at the foot, or at the left on its side. spec/docs/13-mobile.md */
export function TouchShell({ children }: { children: ReactNode }) {
  useEffect(followTouch, [])
  const { page, sheet, ask, locked } = useTouchState()
  const screen = useNavigation((s) => s.screen)
  const connected = useVehicles((s) => Object.keys(s.vehicles).length > 0), armed = useField('armed', false)
  const tools = appWindows.find((w) => w.id === 'tools')
  const close = () => useTouchState.setState({ page: undefined })
  return (
    <div className="app touch" data-part="app" data-connected={connected || undefined} data-armed={armed || undefined}>
      <PartBoundary name="Top bar"><TouchBar /></PartBoundary>
      <PartBoundary name="Left bar"><Foot /></PartBoundary>
      <div className="main">
        <Downloading />
        <div className="stage-area" data-under={page !== undefined || undefined}>
          {children}
          {page === 'link' && <div className="tpage"><ErrorBoundary name="Connection"><ConnectionPanel onClose={close} /></ErrorBoundary></div>}
          {page === 'more' && <div className="tpage"><ErrorBoundary name="More"><More /></ErrorBoundary></div>}
          {page === 'tools' && tools && <div className="tpage pad"><ErrorBoundary name="Tools"><Suspense fallback={null}><tools.View /></Suspense></ErrorBoundary></div>}
        </div>
        {ask && (
          <div className="trow" data-part="command-row" data-screen={screen}>
            <IconButton icon="x" label="Cancel" filled iconSize={22} onClick={() => ask.done(false)} />
            <Slide danger={ask.danger} onSent={() => ask.done(true)}>{ask.text}</Slide>
          </div>
        )}
      </div>
      {sheet === 'modes' && <ModeSheet />}
      {sheet === 'arm' && <ArmSheet />}
      {locked && <Locked />}
    </div>
  )
}

/** ArduPilot sends its telemetry at a quarter of the rate meanwhile (GCS_Common.cpp get_reschedule_interval_ms), so the HUD moves in steps. */
function Downloading() {
  const now = useParamDownload((s) => s.now)
  if (!now) return null
  return (
    <div className="tload" role="status">
      <span className="el">Getting parameters{now.percent >= 0 && ` ${Math.round(now.percent)}%`}</span>
      <ProgressBar label="Getting parameters" value={now.percent} />
      <span className="t2 el">Telemetry is slower until done</span>
    </div>
  )
}

/** For a pocket: only the slide does something. What it says and shows goes on. */
function Locked() {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { box.current?.showModal() }, [])
  return (
    <dialog ref={box} className="tlock" aria-label="The screen is locked" onCancel={(e) => e.preventDefault()}>
      <span className="tlock-note"><Icon name="lock" size={18} />Locked. Alarms stay on.</span>
      <Slide onSent={() => useTouchState.setState({ locked: false })}>Slide to unlock</Slide>
    </dialog>
  )
}

/** Five on a phone, and MORE has the rest; all of them on a tablet. */
function Foot() {
  const phone = useForm((s) => s.form === 'phone')
  const now = useNavigation((s) => s.screen), page = useTouchState((s) => s.page)
  const light = useLook((s) => s.light), other = light ? 'dark' : 'light'
  const kind = driven(useSelectedVehicle())
  const more = page === 'more' || (phone && page === undefined && (now === 'sitl' || now === 'settings'))
  const item = (label: string, icon: IconName, on: boolean, go: () => void, name?: string) => (
    <button key={label} type="button" className={cx('tnav', on && 'on')} data-part="nav-item" aria-label={name} aria-current={on ? 'page' : undefined} onClick={go}><Icon name={icon} size={22} /><span>{label}</span></button>
  )
  const screen = (s: Exclude<Screen, 'plugin'>) => {
    const { label, icon } = screenButton(s, kind)
    return item(label, icon, page === undefined && now === s && !more, () => {
      navigate(s)
      if (s === 'setup') useTouchState.setState({ listing: true })
    })
  }
  return (
    <nav className="tfoot" data-part="nav" aria-label="Screens">
      {!phone && <span className="mark"><Icon name="td-mark" size={30} label="Titan Dynamics" /></span>}
      {screen('fly')}{screen('plan')}{screen('setup')}
      {item('TOOLS', 'tools', page === 'tools', () => useTouchState.setState({ page: 'tools' }))}
      {phone ? item('MORE', 'more', more, () => useTouchState.setState({ page: 'more' })) : <>
        <span className="grow" />
        {!inBrowser && screen('sitl')}
        {item(other.toUpperCase(), light ? 'moon' : 'sun', false, () => writeSetting(modeKey, other), `Use the ${other} theme`)}
        {screen('settings')}
      </>}
    </nav>
  )
}
