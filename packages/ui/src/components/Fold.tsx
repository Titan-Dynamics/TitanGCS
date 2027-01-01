import './Fold.css'
import { useRef, useState, type ReactNode } from 'react'
import { useFold, useLinger, useStay } from '../theme/motion.ts'
import { cx } from './cx.ts'

/** What is under a heading that opens and closes. What is in it is there only while it is open, or closing. */
export function Fold({ open, id, children }: { open: boolean; id?: string | undefined; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [there, gone] = useStay(open)
  useFold(box, open, gone)
  return <div ref={box} id={id} className="fold-box" inert={!open} aria-hidden={!open || undefined}>{there && children}</div>
}
/** longer than it takes to close (Fold.css), in ms */
const LEAVES = 320
/** What comes and goes at the side of something, in a row with gaps of 8 px, or of its --gap: its room opens and closes. One that is there from the start does not move. */
export function Beside({ open, children }: { open: boolean; children: ReactNode }) {
  const there = useLinger(open, LEAVES), [last, setLast] = useState({ open, came: false })
  if (last.open !== open) setLast({ open, came: open })
  return there ? <span className={cx('beside', !open && 'gone', last.came && 'came')} inert={!open} aria-hidden={!open || undefined}><span>{children}</span></span> : null
}
