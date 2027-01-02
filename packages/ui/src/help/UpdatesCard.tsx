import { useEffect, useState } from 'react'
import type { AppInfo } from '@tgcs/core/api/desktop.ts'
import { Button, Card, Checkbox, IconButton, LinkButton, showError, showMessage, Tag } from '../components/index.ts'
import { checkForUpdate, devUpdates, update, useUpdate } from '../shell/platform.tsx'
import { desktop, readSetting, useSetting } from '../stores/index.ts'
import { useSelectedVehicle } from '../stores/vehicles.ts'
import { problemUrl, repository } from './links.ts'

export const releasesUrl = `${repository}/releases`
export const openPage = (url: string): void => void desktop.call('shell.openExternal', { url }).catch((e: unknown) => showError('The page was not opened', e))
let known: AppInfo | undefined
export function useAppInfo(): AppInfo | undefined {
  const [info, setInfo] = useState(known)
  useEffect(() => void desktop.call('app.info', {}).then((i) => setInfo((known = i)), () => undefined), [])
  return info
}
const systems: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }
/** Opens a new issue in the person's browser, with what is running and the vehicle filled in. */
export function useReport(): () => void {
  const info = useAppInfo(), vehicle = useSelectedVehicle()
  const details = [`TitanGCS ${info?.version ?? ''}`, `${systems[info?.platform ?? ''] ?? info?.platform ?? ''}, ${info?.runtime ?? ''}`, ...(vehicle ? [`Vehicle: ${vehicle.firmware}`] : [])].join('\n')
  return () => openPage(problemUrl(details))
}
/** The version in use, the kind of updates wanted, and the new one when there is one. TP ConfigPlanner's update buttons, UpdateNotice.cs */
export function UpdatesCard() {
  const info = useAppInfo(), report = useReport()
  const [dev, setDev] = useSetting('beta_updates', devUpdates)
  const [atStart, setAtStart] = useSetting('update_at_start', true)
  const last = useUpdate(), check = last.dev === dev ? last.check : undefined
  const offered = check?.offered
  const [checking, setChecking] = useState(false)
  const look = () => {
    setChecking(true)
    void checkForUpdate().finally(() => setChecking(false)).then((c) => { if (!c.offered) void showMessage('Updates', `No update found.\n${c.running}`) }, (e: unknown) => showError('Updates', e))
  }
  // as the card opens, and for the other kind once that is chosen; without an answer it says only what runs
  useEffect(() => { if (!readSetting('offline', false)) checkForUpdate().catch(() => undefined) }, [dev])
  return (
    <Card title={<span className="fx g8">Updates{info && (check?.latest ? <Tag tone="accent">{`Running latest, ${info.version}`}</Tag> : <Tag>{`Running ${info.version}`}</Tag>)}{offered && <Tag tone="accent">{`Latest ${offered.version}`}</Tag>}</span>} end={<IconButton icon="github" iconSize={18} label="GitHub" onClick={() => openPage(repository)} />}>
      {offered && (
        <div className="col g6" role="status">
          <span className="bb">{offered.dev ? 'A new dev build is available' : `TitanGCS ${offered.version} is available`}</span>
          {offered.changes.length > 0 && <><span className="s12 t2">{offered.changes.length === 1 ? 'Latest change' : 'Latest changes'}</span><ul className="s12">{offered.changes.map((c) => <li key={c}>{c}</li>)}</ul></>}
          <LinkButton className="s12" onClick={() => openPage(offered.page)}>See all changes</LinkButton>
        </div>
      )}
      <div className="fx g16 wrap">
        <Checkbox checked={atStart} onChange={setAtStart}>Install updates on start</Checkbox>
        <Checkbox checked={dev} onChange={setDev}>Dev (beta) updates</Checkbox>
      </div>
      <div className="fx g6 wrap">
        {offered && <Button variant="primary" onClick={() => void update()}>Update</Button>}
        <Button disabled={checking} onClick={look}>{checking ? 'Checking' : 'Check for updates'}</Button>
        <Button onClick={() => openPage(releasesUrl)}>Releases</Button>
        <Button onClick={report}>Report issue</Button>
      </div>
    </Card>
  )
}
