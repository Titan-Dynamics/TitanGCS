import './Row.css'
import type { ComponentProps, ReactNode } from 'react'
import { cx } from './cx.ts'

/** A line of a list, 34 px with a rule under it. Put `<div className="tb">` around a list for an outline. */
export function Row({ selected, height, className, style, ...rest }: ComponentProps<'div'> & { selected?: boolean; height?: number }) {
  return <div data-part="row" className={cx('row', selected && 'on', className)} style={{ height, ...style }} {...rest} />
}
export interface KeyValueProps {
  name: ReactNode
  /** a reading, in bold: "9 m/s" */
  value?: ReactNode
  /** what sets it, at the right: a field, a list, a button */
  children?: ReactNode
  /** a line under the row that says more */
  hint?: ReactNode
  /** the row's tooltip */
  tip?: string | undefined
  /** it belongs to the row above: its name is set in */
  indent?: boolean | undefined
  className?: string | undefined
}
/** Whether there is anything to show: not nothing, false or an empty text. */
const some = (x: ReactNode): boolean => x !== undefined && x !== null && x !== false && x !== ''
/**
 * A name, and its value or what sets it: "Default  9 m/s", "Baud  [57600 v]". The name is at the left in the quieter color, and
 * narrows first where the row is short of room.
 */
export function KeyValue({ name, value, children, hint, tip, indent, className }: KeyValueProps) {
  return (
    <div className={cx('kv', indent && 'in', className)} data-tip={tip}>
      <span className="k">{name}</span>
      {value !== undefined && <span className="v n">{value}</span>}
      {some(children) && <span className="ctl">{children}</span>}
      {some(hint) && <span className="hint">{hint}</span>}
    </div>
  )
}
