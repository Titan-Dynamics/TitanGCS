import './Button.css'
import type { ComponentProps, ReactNode } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { cx } from './cx.ts'

type ButtonBase = Omit<ComponentProps<'button'>, 'type'>
export interface ButtonProps extends ButtonBase {
  /**
   * `primary` is the surface's one main action; `accent` the blue fill; `danger` the red fill (Write, Stop);
   * `danger-text` a quiet button with red text (Delete); `ghost` has no fill; `go` the green fill of what starts something that
   * `danger` then stops (TP's StartStopButton: Start and Stop, Record HUD and Stop Recording).
   */
  variant?: 'default' | 'primary' | 'accent' | 'danger' | 'danger-text' | 'ghost' | 'go'
  size?: 'small' | 'normal' | 'large'
  icon?: IconName | undefined
  /** shows a spinner and takes no presses */
  busy?: boolean
  /** a number in a badge: "Write 3" */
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

type PairProps = Pick<ButtonProps, 'busy' | 'disabled' | 'tip' | 'onClick' | 'className'> & { 'data-autofocus'?: true | undefined }
/** The one Refresh, and PLAN's Read: the same color, weight and height everywhere, and at the left of Write where there is one. */
export const RefreshButton = ({ children = 'Refresh', className, ...rest }: PairProps & { children?: string }) => <Button variant="accent" className={cx('rf', className)} {...rest}>{children}</Button>
/** The one Write, of what goes to the vehicle: red, with how many changes wait where that is known. */
export const WriteButton = ({ busy, count, className, ...rest }: PairProps & { count?: number | undefined }) => (
  <Button variant="danger" className={cx('wr', className)} busy={busy ?? false} count={busy ? undefined : count || undefined} {...rest}>{busy ? 'Writing' : 'Write'}</Button>
)

export interface IconButtonProps extends ButtonBase {
  icon: IconName
  /** its name, for screen readers and as the tooltip */
  label: string
  iconSize?: number
  /** as high as a small Button */
  small?: boolean
  /** with a fill, for one that stands among fields */
  filled?: boolean
  /** for a toggle */
  pressed?: boolean
}
export function IconButton({ icon, label, small, iconSize = small ? 14 : 16, filled, pressed, className, ...rest }: IconButtonProps) {
  return (
    <button type="button" data-part="icon-button" className={cx('ib', small && 'sm', filled && 'f', className)} aria-label={label} data-tip={label} aria-pressed={pressed} {...rest}>
      <Icon name={icon} size={iconSize} />
    </button>
  )
}

/** Text in the accent color that does something here. */
export function LinkButton({ className, children, ...rest }: ButtonBase & { children: ReactNode }) {
  return <button type="button" className={cx('lk', className)} {...rest}>{children}</button>
}
