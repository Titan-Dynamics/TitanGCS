import './Fold.css'
import { useRef, type ReactNode } from 'react'
import { useFold, useStay } from '../theme/motion.ts'

/** What is under a heading that opens and closes. What is in it is there only while it is open, or closing. */
export function Fold({ open, id, children }: { open: boolean; id?: string | undefined; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [there, gone] = useStay(open)
  useFold(box, open, gone)
  return <div ref={box} id={id} className="fold-box" inert={!open} aria-hidden={!open || undefined}>{there && children}</div>
}
