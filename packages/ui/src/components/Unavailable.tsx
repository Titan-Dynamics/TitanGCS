import './Unavailable.css'
import type { ReactNode } from 'react'
import { cx } from './cx.ts'

/** What can't be used now is still there, out of focus, with why over it. Without a `why` it is as if this were not there. */
export function Unavailable({ why, className, children }: { why: string | undefined; className?: string; children: ReactNode }) {
  const off = why !== undefined
  return (
    <div className={cx('unavailable', className)}>
      <div className="of" inert={off} aria-hidden={off || undefined}>{children}</div>
      {off && <div className="why s14 b">{why}</div>}
    </div>
  )
}
