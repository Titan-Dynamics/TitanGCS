import './Card.css'
import type { ComponentProps, ReactNode } from 'react'
import { cx } from './cx.ts'

export interface CardProps extends Omit<ComponentProps<'section'>, 'title'> {
  title?: ReactNode
  /** outlined in the accent: the one in use */
  active?: boolean
  /** its contents in one line */
  row?: boolean
  /** at the right of its title: a tick that has the card on */
  end?: ReactNode
}
export function Card({ title, active, row, end, className, children, ...rest }: CardProps) {
  return (
    <section data-part="card" className={cx('card', active && 'active', row && 'row-card', className)} {...rest}>
      {title !== undefined && (end === undefined ? <span className="ct">{title}</span> : <div className="ch"><span className="ct">{title}</span>{end}</div>)}
      {children}
    </section>
  )
}
