import { create } from 'zustand'
import { onSettings, readSetting } from './settings.ts'

/** What the interface is laid out for: a mouse and keyboard, or touch on a phone or a tablet. spec/docs/13-mobile.md, "Which layout" */
export type Form = 'desktop' | 'phone' | 'tablet'
/** SETTINGS: Auto, Desktop or Touch */
export const FORM = 'Interface_Form'
export const forms = ['Auto', 'Desktop', 'Touch'] as const
/** a phone's shorter side is under this, in the screen's own CSS px */
const TABLET = 600
/** A phone's interface is drawn at this part of its size, so that more of it is seen: its page is wider in CSS px than its screen. */
const PHONE = 0.75

/** `coarse`: the main pointer is a finger. */
export function formOf(chosen: string, coarse: boolean, width: number, height: number): Form {
  if (chosen === 'Desktop' || (chosen !== 'Touch' && !coarse)) return 'desktop'
  return Math.min(width, height) < TABLET ? 'phone' : 'tablet'
}

/** `scale`: how large a CSS px of the page is, of one of the screen. */
export const useForm = create<{ form: Form; upright: boolean; scale: number }>(() => ({ form: 'desktop', upright: false, scale: 1 }))
export const useTouch = (): boolean => useForm((s) => s.form !== 'desktop')
export const isTouch = (): boolean => useForm.getState().form !== 'desktop'
/** How many of the screen's pixels a CSS px of the page is, which `devicePixelRatio` alone does not say where it is scaled. */
export const pixelRatio = (): number => (window.devicePixelRatio || 1) * useForm.getState().scale

/** One value for the whole interface, on the root as `data-form` and `data-upright`, from the first render on. */
export function startForm(): void {
  const coarse = matchMedia('(pointer: coarse)')
  const page = document.querySelector<HTMLMetaElement>('meta[name="viewport"]'), whole = page?.content ?? ''
  const look = () => {
    // the keyboard on the screen takes from the height, and is no reason to lay it all out again
    const typing = document.activeElement?.matches('input, textarea, [contenteditable]') === true
    const now = useForm.getState(), scale = Math.min(1, visualViewport?.scale ?? 1)
    const form = typing && now.form !== 'desktop' && coarse.matches ? now.form : formOf(readSetting(FORM, 'Auto'), coarse.matches, innerWidth * scale, innerHeight * scale)
    const upright = typing && form !== 'desktop' ? now.upright : innerHeight > innerWidth
    if (form !== now.form || upright !== now.upright || scale !== now.scale) useForm.setState({ form, upright, scale })
    // a browser on a computer takes no notice of it
    const content = form === 'phone' ? whole.replace('initial-scale=1', `initial-scale=${PHONE}, minimum-scale=${PHONE}, maximum-scale=${PHONE}`) : whole
    if (page && page.content !== content) page.content = content
    const root = document.documentElement
    root.dataset['form'] = form
    root.toggleAttribute('data-touch', form !== 'desktop')
    root.toggleAttribute('data-upright', upright)
  }
  look()
  addEventListener('resize', look)
  visualViewport?.addEventListener('resize', look)
  coarse.addEventListener('change', look)
  onSettings(look)
}
