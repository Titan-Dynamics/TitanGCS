import { Button, Card, KeyValue } from '../components/index.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { usePlugins } from './store.ts'

/** In SETTINGS: how many there are, and the way to the manager. */
export function PluginsCard() {
  const plugins = usePlugins((s) => s.plugins)
  return (
    <Card title="Plugins">
      <KeyValue name="Installed" value={String(plugins.length)} />
      <KeyValue name="Running" value={String(plugins.filter((p) => p.state === 'running').length)} />
      <div className="fx g6"><Button size="small" onClick={() => showWindow('plugins')}>Plugin Manager</Button></div>
    </Card>
  )
}
