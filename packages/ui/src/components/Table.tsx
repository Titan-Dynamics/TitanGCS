import './Row.css'
import './Table.css'
import { useRef, type CSSProperties, type ReactNode } from 'react'
import { useColumns } from '../theme/motion.ts'
import { cx } from './cx.ts'

export interface TableProps {
  /** what it lists, for who can't see it */
  label: string
  /** the columns, as grid-template-columns: "24px minmax(110px,2fr) 90px" */
  columns: string
  heads: readonly ReactNode[]
  /** px it keeps at least: a narrower place scrolls it sideways */
  least?: number | undefined
  /** the headings stay in sight as it scrolls; give it a height or a max-height to scroll in */
  sticky?: boolean | undefined
  /** the rows share their columns, so that one of max-content is as wide as its widest cell, and goes over into another width */
  fit?: boolean | undefined
  /** lower rows, with fields written without a box round them */
  dense?: boolean | undefined
  className?: string | undefined
  style?: CSSProperties | undefined
  children: ReactNode
}
/**
 * A table of a few rows of Tr, each a grid of `columns`, with its headings on the heading ground and a rule under each row, in the
 * lists' outline. For a long list, one to sort or one of thousands: VirtualTable.
 */
export function Table({ label, columns, heads, least, sticky, fit, dense, className, style, children }: TableProps) {
  const table = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null)
  useColumns(table, head, fit ?? false)
  return (
    <div ref={table} className={cx('tb gt', sticky && 'sticky', fit && 'fit', dense && 'dense', className)} role="table" aria-label={label} style={{ '--cols': columns, '--least': `${least ?? 0}px`, ...style } as CSSProperties}>
      <div ref={head} role="row" className="th">{heads.map((h, i) => <span role="columnheader" key={i}>{h}</span>)}</div>
      {children}
    </div>
  )
}
/** A row of a Table. `now`: the one that is current, in the colors of what is chosen. `off`: one that is not in use, quieter. */
export function Tr({ cells, now, off, label, className }: { cells: readonly ReactNode[]; now?: boolean | undefined; off?: boolean | undefined; label?: string | undefined; className?: string | undefined }) {
  return <div role="row" className={cx(now && 'now seld', off && 'off', className)} aria-label={label} aria-current={now || undefined}>{cells.map((c, i) => <span role="cell" key={i}>{c}</span>)}</div>
}
