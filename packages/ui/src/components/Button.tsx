import './Button.css'
import type { ComponentProps, ReactNode } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { cx } from './cx.ts'

type ButtonBase = Omit<ComponentProps<'button'>, 'type'>
export interface ButtonProps extends ButtonBase {
  /**
   * `primary` is the surface's one main action; `accent` the blue fill; `danger` the red fill (Write Params, Stop);
   * `danger-text` a quiet button with red text (Delete); `ghost` has no fill; `go` the green fill of what starts something that
   * `danger` then stops (TP's StartStopButton: Start and Stop, Record HUD and Stop Recording).
   */
  variant?: 'default' | 'primary' | 'accent' | 'danger' | 'danger-text' | 'ghost' | 'go'
  size?: 'small' | 'normal' | 'large'
  icon?: IconName | undefined
  /** shows a spinner and takes no presses */
  busy?: boolean
  /** a number in a badge: "Write Params 3" */
  count?: number | undefined
  /** shown on hover */
  tip?: string | undefined
}
const variants = { default: '', primary: 'pri', accent: 'acc', danger: 'dn', 'danger-text': 'dt', ghost: 'gh', go: 'go' }
const sizes = { small: 'sm', normal: '', large: 'lg' }

export function Button({ variant = 'default', size = 'normal', icon, busy, count, tip, className, children, disabled, 'aria-label': name, ...rest }: ButtonProps) {
  return (
    <button type="button" data-part="button" data-variant={variant} className={cx('btn', variants[variant], sizes[size], busy && 'busy', className)} disabled={disabled || busy} aria-busy={busy} data-tip={tip} aria-label={name} {...rest}>
      {busy ? <i className="spin" /> : icon && <Icon name={icon} size={size === 'small' ? 14 : 16} />}
      {children}
      {count !== undefined && <span className="count">{count}</span>}
    </button>
  )
}

export interface IconButtonProps extends ButtonBase {
  icon: IconName
  /** its name, for screen readers and as the tooltip */
  label: string
  iconSize?: number
  /** with a fill, for one that stands among fields */
  filled?: boolean
  /** for a toggle */
  pressed?: boolean
}
export function IconButton({ icon, label, iconSize = 16, filled, pressed, className, ...rest }: IconButtonProps) {
  return (
    <button type="button" data-part="icon-button" className={cx('ib', filled && 'f', className)} aria-label={label} data-tip={label} aria-pressed={pressed} {...rest}>
      <Icon name={icon} size={iconSize} />
    </button>
  )
}

/** Text in the accent color that does something here. */
export function LinkButton({ className, children, ...rest }: ButtonBase & { children: ReactNode }) {
  return <button type="button" className={cx('lk', className)} {...rest}>{children}</button>
}
