import { Card, cx, EmptyState, Icon, LinkButton } from '../components/index.ts'
import { inBrowser } from '../stores/browser.ts'
import { countDownload, DesktopDownload, offersDesktop, releasePage, systemOf } from '../connection/DesktopDownload.tsx'
import { SiteView } from '../setup/pages/webtools/WebTool.tsx'
import { useGuide } from './guide.ts'
import { helpLinks, type HelpLink } from './links.ts'
import { openPage, useReport } from './UpdatesCard.tsx'
import './help.css'

/**
 * The guides, and the guide that is chosen beside them: updates and the version are in SETTINGS, and the open source licenses are
 * found in Search. Where the app is a page of a browser, which shows no site inside another's, a guide opens in a tab.
 * It is one of TOOLS, as the Console is, and the keys are in SETTINGS.
 */
export default function Help() {
  const report = useReport()
  const chosen = useGuide((g) => g.tool), guide = helpLinks.find((l) => l.tool === chosen), setGuide = ({ tool }: HelpLink) => useGuide.setState({ tool })
  return (
    <div className="help">
      <div className="help-list">
        {offersDesktop() && (
          <Card title="Desktop App">
            <span className="s12 t2">Adds UDP and TCP links, SITL, RTSP and UDP video, and updates by itself. This is the latest development build.</span>
            <div className="fx g12 wrap"><DesktopDownload from="help" /><LinkButton className="s12" onClick={() => {
              countDownload('help_all', systemOf(navigator.userAgent, navigator.maxTouchPoints))
              openPage(releasePage)
            }}>All Downloads</LinkButton></div>
          </Card>
        )}
        {helpLinks.map((l) => (inBrowser
          ? <button key={l.name} type="button" className="help-link" onClick={() => openPage(l.url)}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="t2 s12 el grow">{l.about}</span><Icon name="ext" size={14} /></button>
          : <button key={l.name} type="button" className={cx('help-link', l === guide && 'on')} aria-current={l === guide || undefined} onClick={() => setGuide(l)}><span style={{ fontWeight: 600 }}>{l.name}</span><span className="t2 s12 el grow">{l.about}</span></button>
        ))}
        {/* in the person's browser, where they are signed in to send it */}
        <button type="button" className="help-link" onClick={report}><span style={{ fontWeight: 600 }}>Report a problem</span><span className="t2 s12 el grow">Opens with the details filled in</span><Icon name="ext" size={14} /></button>
      </div>
      {!inBrowser && <div className="col help-view">{guide ? <SiteView key={guide.tool} tool={guide.tool} title={guide.name} /> : <EmptyState icon="help" title="Choose a guide" />}</div>}
    </div>
  )
}
