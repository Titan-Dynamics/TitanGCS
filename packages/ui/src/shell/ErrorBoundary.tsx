import type { ReactNode } from 'react'
import { Button } from '../components/Button.tsx'
import { EmptyState } from '../components/EmptyState.tsx'
import { Failsafe } from '../components/Failsafe.tsx'
import { showError } from '../components/dialogs.tsx'
import { Icon } from '../theme/Icon.tsx'
import { named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'

interface Props { name: string; children: ReactNode }
const tell = (name: string) => (e: Error) => track(named(name, 'crashed'), { part: name, error: `${e.name}: ${e.message}`.slice(0, 200) })

/** A screen that fails takes itself down, not the frame around it: the link, the mode and the arm state stay in sight. */
export function ErrorBoundary({ name, retries = false, children }: Props & { retries?: boolean }) {
  return (
    <Failsafe retries={retries} onFail={tell(name)} instead={(error, again) => (
      <div className="body">
        <div className="pn grow">
          <EmptyState icon="warn" title={`${name} stopped working`} actions={<>
            <Button variant="primary" onClick={again}>Open it again</Button>
            <Button onClick={() => void showError(`${name} stopped working`, error)}>Show the error</Button>
          </>}>{error.message}</EmptyState>
        </div>
      </div>
    )}>{children}</Failsafe>
  )
}
/** A part of the frame or of a screen: a line says so in its place, and it comes back by itself. */
export function PartBoundary({ name, children }: Props) {
  return (
    <Failsafe retries onFail={tell(name)} instead={(error, again) => (
      <button type="button" className="failed s12" data-tip={error.message} onClick={again}><Icon name="warn" size={16} /><span>{`${name} stopped working`}</span><b>Open it again</b></button>
    )}>{children}</Failsafe>
  )
}
/** What has no place of its own on the screen, as the host of the toasts: it is gone until it comes back by itself. */
export const HostBoundary = ({ id, children }: { id: string; children: ReactNode }) => <Failsafe retries onFail={tell(id)}>{children}</Failsafe>
