import './Row.css'
import './Tiles.css'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { cx } from './cx.ts'

export interface TileOption<T> {
  value: T
  title: ReactNode
  /** a line under the title */
  text?: ReactNode
  /** a third line, in figures: a version, a size */
  note?: ReactNode
  /** its picture */
  art?: ReactNode
  /** its name for who can't see it, where the title is not all of it */
  label?: string | undefined
  disabled?: boolean | undefined
  tip?: string | undefined
}
export interface TilesProps<T> {
  /** what is chosen, for who can't see it */
  label: string
  /** the one chosen, or running; none where it is undefined */
  value: T | undefined
  options: readonly TileOption<T>[]
  onPick(value: T): void
  /** px a tile has at least: as many as fit side by side */
  least?: number
  /** the picture over the words, or beside them */
  art?: 'over' | 'beside'
  /** `radio`: one of them, chosen as a radio button is, the arrows moving the choice; `button`: each starts something, `value` the one going */
  press?: 'radio' | 'button'
}
/** A grid of tiles to choose from, each a picture with its words; the one chosen in the colors of what is chosen. */
export function Tiles<T extends string | number>({ label, value, options, onPick, least = 190, art = 'beside', press = 'radio' }: TilesProps<T>) {
  const radio = press === 'radio'
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!radio || !d) return
    e.preventDefault()
    const open = options.filter((o) => !o.disabled)
    const next = open[(open.findIndex((o) => o.value === value) + d + open.length) % open.length]
    if (!next) return
    onPick(next.value)
    e.currentTarget.querySelectorAll<HTMLElement>(':scope>.ptile')[options.indexOf(next)]?.focus()
  }
  // where none is chosen, the first that can be is the one Tab reaches
  const entry = options.find((o) => o.value === value) ?? options.find((o) => !o.disabled)
  return (
    <div className={cx('ptiles', art)} role={radio ? 'radiogroup' : 'group'} aria-label={label} onKeyDown={keys} style={{ '--least': `${least}px` } as CSSProperties}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value} type="button" className={cx('ptile', on && 'seld')} disabled={o.disabled} data-tip={o.tip} aria-label={o.label}
            {...(radio ? { role: 'radio', 'aria-checked': on, tabIndex: o === entry ? 0 : -1 } : { 'aria-current': on || undefined })} onClick={() => onPick(o.value)}
          >
            {o.art !== undefined && <span className="art" aria-hidden>{o.art}</span>}
            <span className="words">
              <span className="b">{o.title}</span>
              {o.text !== undefined && <span className="t2 s12">{o.text}</span>}
              {o.note !== undefined && <span className="n s12">{o.note}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
