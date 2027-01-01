import './plugins.css'
import { useEffect, useState } from 'react'
import { permissions } from '@tgcs/plugins'
import { Button, Checkbox, Dialog, LinkButton, showError } from '../components/index.ts'
import { confirm } from '../components/dialogs.tsx'
import { desktop } from '../stores/index.ts'
import { findPlugins, isOn, turn, usePlugins, type PluginStatus } from './store.ts'
import { webTools } from '@tgcs/core/api/webview.ts'
import { inBrowser } from '../stores/browser.ts'
import { showGuide } from '../help/guide.ts'
import { inOwnWindow } from '../windows/registry.ts'

const states: Record<PluginStatus['state'], string> = { off: 'Off', starting: 'Starting', running: 'Running', declined: 'Not needed', failed: 'Failed', 'not answering': 'Stopped: hung' }
const mayDo = (p: PluginStatus): string[] => [
  ...p.manifest.permissions.map((x) => permissions[x]), ...(p.manifest.settings.length ? [`Change the settings ${p.manifest.settings.join(', ')}`] : []),
]
/** what it may send a vehicle by itself, without a press: said before it is first run */
const sends = (p: PluginStatus): boolean => p.manifest.permissions.some((x) => x === 'vehicle.send' || x === 'params.write' || x === 'mission.write')
/** it brings a program that the app does not hold to anything: said apart, and before the rest */
const native = (p: PluginStatus): boolean => p.manifest.permissions.includes('native')

/** In SETTINGS, where Ctrl+P goes. TP Plugin/PluginUI.cs, whose changes wait for a restart; here they work at once. */
export default function Manager() {
  const { path, plugins, broken } = usePlugins()
  const [open, setOpen] = useState(false)
  const refresh = () => findPlugins().catch((e: unknown) => showError('Plugins', e))
  useEffect(() => { void refresh() }, [])
  const change = async (p: PluginStatus, on: boolean) => {
    const asks = mayDo(p)
    if (on && !await confirm({ title: 'Plugins', text: `Run ${p.manifest.name}${p.manifest.author && ` by ${p.manifest.author}`}? ${asks.length ? `It may:\n\n${asks.map((a) => `•  ${a}`).join('\n')}${sends(p) ? '\n\nIt runs in the background and can send to the vehicle without asking.' : ''}${native(p) ? '\n\nThis plugin runs a program of its own, which can do anything you can do on this computer. Run it only if you trust where it came from.' : ''}` : 'It asks for nothing beyond the interface.'}`, action: 'Run', ...(native(p) && { danger: true }) })) return
    turn(p, on)
  }
  const failed = plugins.filter((p) => p.errors.length)
  // the guide in Help, beside its list. Where there is no Help to open (a window of the manager's own) or it shows no site (a
  // browser), the same page in the person's browser
  const howTo = () => {
    if (inBrowser || inOwnWindow) return void desktop.call('shell.openExternal', { url: webTools['guide-plugins'].url }).catch((e: unknown) => showError('Plugins', e))
    showGuide('guide-plugins')
  }
  return (
    <div className="plugins col g8">
      <div className="fx g8">
        <Button size="small" disabled={!path} onClick={() => void desktop.call('shell.openDataFolder', { folder: 'plugins' }).catch((e: unknown) => showError('Plugins', e))}>Open Folder</Button>
        <Button size="small" onClick={() => void refresh()}>Refresh</Button>
        {failed.length + broken.length > 0 && <Button size="small" variant="danger-text" onClick={() => setOpen(true)}>Errors</Button>}
        <span className="grow" />
        <LinkButton className="s12" onClick={howTo}>How to install plugins</LinkButton>
        {broken.length > 0 && <span className="s12 yl">{broken.length === 1 ? 'One plugin couldn’t be read' : `${broken.length} plugins couldn’t be read`}</span>}
      </div>
      <div className="table">
        <div className="row head s12 t3"><span>Enabled</span><span>Name</span><span>Author</span><span>Version</span><span>State</span><span>Permissions</span><span>Repository</span></div>
        <div className="list" role="list" aria-label="Plugins">
          {plugins.map((p) => (
            <div className="row" role="listitem" key={p.id} aria-label={p.manifest.name}>
              <span><Checkbox label={`Enable ${p.manifest.name}`} checked={isOn(p)} onChange={(on) => void change(p, on)} /></span>
              <span className="fw6 el" data-tip={p.id}>{p.manifest.name}</span>
              <span className="s12 t2 el">{p.manifest.author}</span>
              <span className="n s12">{p.manifest.version}</span>
              <span className={`s12 ${p.state === 'running' ? 'gn' : p.state === 'failed' || p.state === 'not answering' ? 'rd' : 't2'}`}>{states[p.state]}</span>
              <span className="may s12 t2" data-tip={mayDo(p).join('\n') || undefined}>{p.manifest.permissions.length ? p.manifest.permissions.join(', ') : 'None'}</span>
              <span>{p.manifest.repository !== undefined && <button type="button" className="repo s12" onClick={() => void desktop.call('shell.openExternal', { url: p.manifest.repository! }).catch((e: unknown) => showError('Plugins', e))}>Repository</button>}</span>
            </div>
          ))}
          {plugins.length === 0 && <p className="t3">There are no plugins</p>}
        </div>
      </div>
      {open && (
        <Dialog title="Errors" width={620} onClose={() => setOpen(false)} footer={<Button variant="primary" onClick={() => setOpen(false)}>OK</Button>}>
          <pre className="errs id">{[...broken.map((b) => `${b.folder}\n${b.error}`), ...failed.map((p) => `${p.manifest.name}\n${p.errors.join('\n')}`)].join('\n\n')}</pre>
        </Dialog>
      )}
    </div>
  )
}
