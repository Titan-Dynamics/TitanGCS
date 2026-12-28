import './Pill.css'
import { useMemo, type ComponentProps, type CSSProperties } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { LINK_STEPS, qualityTone } from '../connection/format.ts'
import { cx } from './cx.ts'

/** A see-through strip over a map or video. */
export function Pill({ className, ...rest }: ComponentProps<'div'>) {
  return <div data-part="pill" className={cx('pill', className)} {...rest} />
}
/** The square button over a map. `pressed` makes it a toggle. */
export function Disc({ icon, label, pressed, className, ...rest }: { icon: IconName; label: string; pressed?: boolean } & Omit<ComponentProps<'button'>, 'type'>) {
  return <button type="button" data-part="map-button" className={cx('disc', className)} aria-label={label} data-tip={label} aria-pressed={pressed} {...rest}><Icon name={icon} size={18} /></button>
}
/** A control of the top bar. */
export function Chip({ className, ...rest }: Omit<ComponentProps<'button'>, 'type'>) {
  return <button type="button" data-part="chip" className={cx('chip', className)} {...rest} />
}
/**
 * A link's quality as three bars, lit past 20, 50 and 80 percent in the color of how it is, the others dim: the Titan HUD's
 * (hud/titan/corners.ts, TP HudPainter.cs DrawSystems). By the maintainer in place of a dot that said a link was open, which
 * says nothing of whether anything comes over it. `flash`: nothing comes over it any more: all three are red at half
 * strength, and go on and off each that many ms by the clock, as the HUD's LINK LOST does, in step with it. `large`: 18 px
 * high, for a touch bar, where the top bar's are 12.
 */
export function LinkBars({ quality, flash, large }: { quality: number; flash?: number | undefined; large?: boolean }) {
  const lost = flash !== undefined
  // where in its on and off the clock is as it starts
  const phase = useMemo(() => (flash === undefined ? 0 : Date.now() % (2 * flash)), [flash])
  return (
    <svg className={cx('bars', lost ? 'lost' : qualityTone(quality))} width={large ? 19.5 : 13} height={large ? 18 : 12} viewBox="0 0 13 12" aria-hidden
      style={lost ? { '--flash': `${2 * flash}ms`, '--phase': `${-phase}ms` } as CSSProperties : undefined}>
      {LINK_STEPS.map((past, i) => {
        const height = (0.4 + 0.3 * i) * 12
        return <rect key={past} x={i * 5} y={12 - height} width="3" height={height} className={quality > past ? 'lit' : undefined} />
      })}
    </svg>
  )
}
export function Dot({ tone }: { tone?: 'good' | 'caution' | 'bad' | 'connected' | undefined }) {
  return <i className={cx('dot', tone === 'good' && 'gn', tone === 'caution' && 'yl', tone === 'bad' && 'rd', tone === 'connected' && 'up')} />
}
