import { Button, Card, Checkbox, cx, EmptyState, Icon, KeyValue, LinkButton, showError } from '../components/index.ts'
import { inBrowser } from '../stores/browser.ts'
import { desktop, useSetting } from '../stores/index.ts'
import { useSelectedVehicle } from '../stores/vehicles.ts'
import { countDownload, DesktopDownload, offersDesktop, releasePage, systemOf } from '../connection/DesktopDownload.tsx'
import { showWindow } from '../windows/WindowHost.tsx'
import { SiteView } from '../setup/pages/webtools/WebTool.tsx'
import { ShortcutGrid } from '../shell/ShortcutGrid.tsx'
import { usePage } from '../shell/navigation.ts'
import { helpLinks, problemUrl, type HelpLink } from './links.ts'
import { openPage, useAppInfo } from './UpdatesCard.tsx'
import './help.css'

const systems: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

/**
 * TP GCSViews/Help.cs. By the maintainer it is the guides, with what helps when something is wrong under them, and the guide
 * that is chosen beside them, and the keys under them: updates and the version are in SETTINGS, and the open source licenses are
 * found in Search. Where the app is a page of a browser, which shows no site inside another's, a guide opens in a tab.
 */
export default function Help() {
  const info = useAppInfo()
  const vehicle = useSelectedVehicle()
  const [debug, setDebug] = useSetting('debug_log', false)
  // the guide beside the list: none until one is chosen, so nothing is loaded that nobody asked for. It is HELP's page, so that
  // a link elsewhere in the app opens one: `navigate('help', 'guide-plugins')`
  const [chosen, choose] = usePage<string>('help', '')
  const guide = helpLinks.find((l) => l.tool === chosen), setGuide = (l: HelpLink) => choose(l.tool)
  const details = [`TitanGCS ${info?.version ?? ''}`, `${systems[info?.platform ?? ''] ?? info?.platform ?? ''}, ${info?.runtime ?? ''}`, ...(vehicle ? [`Vehicle: ${vehicle.firmware}`] : [])].join('\n')
  return (
    <div className="body">
      <div className={cx('pn help', inBrowser ? 'grow' : 'beside')}>
        <h1 className="h1">Help</h1>
        <div className="help-cards">
          {offersDesktop() && (
            <Card title="Desktop App">
              <span className="s12 t2">Adds UDP and TCP links, SITL, RTSP and UDP video, and updates by itself. This is the latest development build.</span>
              <div className="fx g12 wrap"><DesktopDownload from="help" /><LinkButton className="s12" onClick={() => {
                countDownload('help_all', systemOf(navigator.userAgent, navigator.maxTouchPoints))
                openPage(releasePage)
              }}>All Downloads</LinkButton></div>
            </Card>
          )}
          <Card title="Guides">
            {helpLinks.map((l) => (inBrowser
              ? <button key={l.name} type="button" className="help-link" onClick={() => openPage(l.url)}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="t2 s12 el grow">{l.about}</span><Icon name="ext" size={14} /></button>
              : <button key={l.name} type="button" className={cx('help-link', l === guide && 'on')} aria-current={l === guide || undefined} onClick={() => setGuide(l)}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="t2 s12 el grow">{l.about}</span></button>
            ))}
            {/* in the person's browser, where they are signed in to send it */}
            <button type="button" className="help-link" onClick={() => openPage(problemUrl(details))}><span style={{ fontWeight: 600 }}>Report a problem</span><span className="t2 s12 el grow">Opens with the details filled in</span><Icon name="ext" size={14} /></button>
            <div className="help-rule" />
            <span className="ct">Something wrong?</span>
            <div className="fx g6 wrap">{!inBrowser && <Button disabled={!info} onClick={() => void desktop.call('shell.showItem', { path: info!.appLogDir }).catch((e: unknown) => showError('The log folder was not opened', e))}>Open Log Folder</Button>}
              <Button onClick={() => showWindow('console')}>Show Console</Button></div>
            {!inBrowser && <KeyValue name="Write a debug log"><Checkbox label="Write a debug log" checked={debug} onChange={setDebug} /></KeyValue>}
          </Card>
          <Card title="Keyboard Shortcuts"><ShortcutGrid columns={1} /></Card>
        </div>
      </div>
      {!inBrowser && <div className="pn grow col help-view">{guide ? <SiteView key={guide.tool} tool={guide.tool} title={guide.name} /> : <EmptyState icon="help" title="Choose a guide" />}</div>}
    </div>
  )
}
