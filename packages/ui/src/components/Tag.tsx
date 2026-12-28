import './Tag.css'
import type { CSSProperties, ReactNode } from 'react'
import { SEVERITY_SHORT } from '@tgcs/core/state/severity.ts'
import { cx } from './cx.ts'

export type Tone = 'good' | 'caution' | 'bad' | 'accent' | 'bright' | 'nav' | 'armed'
const tones = { good: 'gn', caution: 'yl', bad: 'rd', accent: 'cy', bright: 'wh', nav: 'mg', armed: 'armed' }
export function Tag({ tone, children, style }: { tone?: Tone | undefined; children: ReactNode; style?: CSSProperties }) {
  return <span data-part="tag" className={cx('tag', tone && tones[tone])} style={style}>{children}</span>
}

/** How each MAV_SEVERITY looks, 0 emergency to 7 debug; its name is shortened to fit */
const looks = ['crit', 'crit', 'crit', 'crit', 'warn', 'notice', '', ''] as const
export function SeverityTag({ severity }: { severity: number }) {
  return <span className={cx('sev', looks[severity])}>{SEVERITY_SHORT[severity] ?? String(severity)}</span>
}
