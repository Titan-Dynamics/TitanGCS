import './Radio.css'
import { useId, type ReactNode } from 'react'
import { cx } from './cx.ts'

export interface RadiosProps<T> {
  /** the group's name */
  label: string
  value: T
  options: readonly { value: T; label: ReactNode; /** a quieter word after it */ hint?: ReactNode }[]
  onChange: (value: T) => void
  /** each on a ground of its own, for a list to pick from in a window */
  boxed?: boolean
}
/** One of a list, each on a line of its own. A few that fit in a row are a Segmented. */
export function Radios<T extends string | number>({ label, value, options, onChange, boxed = false }: RadiosProps<T>) {
  const name = useId()
  return (
    <div className="col g4" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className={cx('rdl', boxed && 'box')}>
          <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} />
          <span className="rdm" />
          <span className={cx(o.hint !== undefined && 'b')}>{o.label}</span>
          {o.hint !== undefined && <span className="t2 s12">{o.hint}</span>}
        </label>
      ))}
    </div>
  )
}
