import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useGlide } from '../theme/motion.ts'
import { Icon } from '../theme/Icon.tsx'
import { useLook } from '../theme/theme.ts'
import { writeSetting } from '../stores/settings.ts'
import { modeKey } from '../stores/themes.ts'
import { driven, useSelectedVehicle } from '../stores/vehicles.ts'
import { cx } from '../components/cx.ts'
import { useShellActions } from './actions.ts'
import { Minimized } from './Minimized.tsx'
import { listed, navigate, screenButton, useNavigation } from './navigation.ts'
import { inBrowser } from '../stores/browser.ts'
import { PluginIcon, usePluginPage, usePluginScreens } from '../plugins/Screen.tsx'

const within = (e: MouseEvent, el: Element): boolean => {
  const r = el.getBoundingClientRect()
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
}
/** The button of the list a press is on while the window is a picture of itself (motion.ts turn). */
const pictured = (e: MouseEvent, rail: Element | null): Element | undefined =>
  e.target === document.documentElement && document.documentElement.dataset['turn'] ? [...rail?.querySelectorAll('.rl') ?? []].find((b) => within(e, b)) : undefined

/**
 * The logo, and the screens under it. The theme says whether they are always there or hidden until asked for (`reveal`), and whether
 * they lie over the page or it makes room (`mode`). Hidden, they come in while the mouse is on the logo, at the window's left edge or on them, from the keyboard while the focus is, and with a press on the logo until one outside.
 */
export function Rail({ mode, reveal }: { mode: 'push' | 'overlay'; reveal: 'always' | 'hover' }) {
  const hides = reveal === 'hover'
  const [over, setOver] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // not for a mouse on its way past the logo, nor away for one that cuts a corner
  const soon = (to: boolean) => {
    clearTimeout(timer.current)
    if (to !== over) timer.current = setTimeout(() => setOver(to), to ? 60 : 250)
  }
  // While one screen gives way to another with both moving (motion.ts turn) the window is a picture of itself, and the mouse is
  // told to have left what it is still on. It has left once it is outside this, which is watched for from then on.
  const watch = useRef<() => void>(undefined)
  const enter = (to: boolean) => (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return
    watch.current?.()
    const box = e.currentTarget
    const on = (x: number, y: number) => [box, box.querySelector('.rail')].some((el) => {
      const r = el?.getBoundingClientRect()
      return r !== undefined && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
    })
    if (to || !on(e.clientX, e.clientY)) return soon(to)
    const move = (m: globalThis.PointerEvent) => {
      if (on(m.clientX, m.clientY)) return
      watch.current?.()
      soon(false)
    }
    window.addEventListener('pointermove', move)
    watch.current = () => {
      window.removeEventListener('pointermove', move)
      watch.current = undefined
    }
  }
  useEffect(() => () => {
    clearTimeout(timer.current)
    watch.current?.()
  }, [])
  const box = useRef<HTMLElement>(null)
  // a press on that picture reaches the page's root alone: it is given to the button it is on, so that the next screen need not wait for the last
  useEffect(() => {
    let pressed: Element | null | undefined
    const down = (e: globalThis.PointerEvent) => { pressed = pictured(e, box.current) ?? (e.target as Element).closest('.rail>.rl') }
    const click = (e: globalThis.MouseEvent) => {
      const button = pressed
      pressed = undefined
      if (e.target === document.documentElement && button instanceof HTMLElement && within(e, button)) button.click()
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('click', click)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('click', click)
    }
  }, [])
  useEffect(() => {
    if (!over) return
    const press = (e: globalThis.PointerEvent) => { if (!(e.target as Element).closest('.rails') && !pictured(e, box.current)) setOver(false) }
    window.addEventListener('pointerdown', press)
    return () => { window.removeEventListener('pointerdown', press) }
  }, [over])
  useGlide(box, ':scope>[aria-current]', [{ of: '::before' }])
  const now = useNavigation((s) => s.screen), kind = driven(useSelectedVehicle())
  const plugins = usePluginScreens(), pluginPage = usePluginPage()
  const tools = useShellActions((s) => s.tools)
  const light = useLook((s) => s.light), other = light ? 'dark' : 'light'
  return (
    <div
      className="rails" data-lies={mode === 'overlay' || undefined} onPointerEnter={enter(true)} onPointerLeave={enter(false)}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) soon(true) }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) soon(false) }}
      onKeyDown={(e) => { if (e.key === 'Escape' && over) setOver(false) }}
    >
      {hides
        ? <button type="button" className="mark" aria-label="Show the screens" aria-expanded={over} onClick={() => { clearTimeout(timer.current); setOver(true) }}><Icon name="td-mark" size={22} /></button>
        : <span className="mark"><Icon name="td-mark" size={22} label="Titan Dynamics" /></span>}
      {hides && <i className="edge" />}
    <nav className={cx('rail', over && 'over')} ref={box} data-part="nav" aria-label="Screens">
      {listed.filter((s) => s !== 'sitl' || !inBrowser).map((s) => {
        const { label, icon } = screenButton(s, kind)
        return <button key={s} type="button" className="rl" data-part="nav-item" aria-current={s === now ? 'page' : undefined} onClick={() => navigate(s)}><Icon name={icon} size={20} />{label}</button>
      })}
      {plugins.map((p) => (
        <button key={p.id} type="button" className="rl" data-part="nav-item" data-tip={p.title} aria-label={p.title} aria-current={now === 'plugin' && pluginPage === p.id ? 'page' : undefined} onClick={p.open}><PluginIcon shape={p.icon} size={20} /><span className="el rl-name">{p.title.toUpperCase()}</span></button>
      ))}
      <Minimized />
      <span className="grow" />
      <button type="button" className="rl sm" disabled={!tools} onClick={tools}><Icon name="tools" size={19} />TOOLS</button>
      <button type="button" className="rl sm" aria-label={`Use the ${other} theme`} onClick={() => writeSetting(modeKey, other)}><Icon name={other === 'light' ? 'sun' : 'moon'} size={19} />{other.toUpperCase()}</button>
      {/* the planner's own settings, under the theme's button: TP's CONFIG > Planner */}
      <button type="button" className="rl sm" data-part="nav-item" aria-current={now === 'settings' ? 'page' : undefined} onClick={() => navigate('settings')}><Icon name="gear" size={19} />SETTINGS</button>
    </nav>
    </div>
  )
}
