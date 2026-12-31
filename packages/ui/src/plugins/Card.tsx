import { Button, Card, KeyValue } from '../components/index.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { usePlugins } from './store.ts'

/** In SETTINGS: how many there are, and the way to the manager, on one line (by the maintainer). */
export function PluginsCard() {
  const plugins = usePlugins((s) => s.plugins)
  return (
    <Card title="Plugins">
      <div className="fx g16">
        <KeyValue name="Installed" value={String(plugins.length)} />
        <KeyValue name="Running" value={String(plugins.filter((p) => p.state === 'running').length)} />
        <span className="grow" />
        <Button onClick={() => showWindow('plugins')}>Plugin Manager</Button>
      </div>
    </Card>
  )
}
