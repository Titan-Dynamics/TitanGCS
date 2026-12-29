import { Icon, Segmented, type IconName } from '../../components/index.ts'
import { openFlyTab } from '../../fly/open-tab.ts'
import { inBrowser } from '../../stores/browser.ts'
import { writeSetting } from '../../stores/settings.ts'
import { modeKey } from '../../stores/themes.ts'
import { useLinks, useSelectedVehicle, vehicleName } from '../../stores/vehicles.ts'
import { useLook } from '../../theme/theme.ts'
import { navigate } from '../navigation.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import { useTouchState } from './state.ts'
import { PluginIcon, usePluginScreens } from '../../plugins/Screen.tsx'

/** What the rail has and a phone's foot has no room for. */
export function More() {
  const light = useLook((s) => s.light), v = useSelectedVehicle(), plugins = usePluginScreens()
  const only = useLinks((s) => Object.values(s.links).find((l) => l.state === 'open'))
  const row = (icon: IconName, name: string, go: (() => void) | undefined, about?: string) => (
    <button key={name} type="button" className="tmore" disabled={!go} onClick={go}><Icon name={icon} size={22} /><span className="col grow"><span className="b">{name}</span>{about && <span className="t2 s12">{about}</span>}</span>{go && <Icon name="right" size={18} />}</button>
  )
  return (
    <div className="tmores">
      <div className="tmore-head"><Icon name="td-mark" size={40} /><span className="col grow"><span className="h2 el">{only ? 'Connected' : 'Not connected'}</span><span className="t2 el">{only ? `${v ? `${vehicleName(v)}, ` : ''}${only.label}` : 'No link is open'}</span></span>
        <button type="button" className="btn" onClick={() => useTouchState.setState({ page: 'link' })}>Link</button></div>
      {row('gear', 'SETTINGS', () => navigate('settings'))}
      {row('layers', 'Offline Maps', () => showWindow('offline-maps'))}
      {row('clock', 'Flight Logs', () => openFlyTab('tabTLogs'))}
      {row('help', 'HELP', () => navigate('help'))}
      {row('sitl', 'SITL', inBrowser ? undefined : () => navigate('sitl'), inBrowser ? 'Needs TitanGCS on a laptop' : undefined)}
      {plugins.map((p) => <button key={p.id} type="button" className="tmore" onClick={p.open}><PluginIcon shape={p.icon} size={22} /><span className="grow b el">{p.title}</span><Icon name="right" size={18} /></button>)}
      {row('lock', 'Lock the Screen', () => useTouchState.setState({ page: undefined, locked: true }), 'For your pocket. Alarms stay on.')}
      <div className="tmore"><Icon name={light ? 'sun' : 'moon'} size={22} /><span className="grow b">LIGHT</span>
        <Segmented label="Theme" look="accent" value={light ? 'light' : 'dark'} onChange={(m) => writeSetting(modeKey, m)} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></div>
    </div>
  )
}
