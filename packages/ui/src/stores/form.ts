import { create } from 'zustand'
import { onSettings, readSetting } from './settings.ts'

/** How the interface is laid out: the full one, or the mobile one in the size of a phone or a tablet. spec/docs/13-mobile.md, "Which layout" */
export type Form = 'full' | 'phone' | 'tablet'
/** SETTINGS: Auto is the mobile one on a phone, and the full one on all else */
export const FORM = 'Interface_Form'
export const forms = [{ value: 'Auto', label: 'Auto' }, { value: 'Full', label: 'Full' }, { value: 'Mobile', label: 'Mobile' }]
/** a phone's shorter side is under this, in the screen's own CSS px */
const TABLET = 600
/** A phone's interface is drawn at this part of its size, so that more of it is seen: its page is wider in CSS px than its screen. */
const PHONE = 0.75
/** The full interface has room from this width on, as the desktop's least window; on a narrower screen it is drawn smaller. */
const FULL = 800

/** `coarse`: the main pointer is a finger. */
export function formOf(chosen: string, coarse: boolean, width: number, height: number): Form {
  const small = Math.min(width, height) < TABLET
  if (chosen === 'Full' || (chosen !== 'Mobile' && !(coarse && small))) return 'full'
  return small ? 'phone' : 'tablet'
}

/** `finger`: the device is used by touch, whichever layout it has. `scale`: how large a CSS px of the page is, of one of the screen. */
export const useForm = create<{ form: Form; finger: boolean; upright: boolean; scale: number }>(() => ({ form: 'full', finger: false, upright: false, scale: 1 }))
/** The mobile interface. */
export const useMobile = (): boolean => useForm((s) => s.form !== 'full')
export const isMobile = (): boolean => useForm.getState().form !== 'full'
export const useFinger = (): boolean => useForm((s) => s.finger)
export const isFinger = (): boolean => useForm.getState().finger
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
    const form = typing && coarse.matches ? now.form : formOf(readSetting(FORM, 'Auto'), coarse.matches, innerWidth * scale, innerHeight * scale)
    const upright = typing && form !== 'full' ? now.upright : innerHeight > innerWidth, finger = coarse.matches || form !== 'full'
    if (form !== now.form || finger !== now.finger || upright !== now.upright || scale !== now.scale) useForm.setState({ form, finger, upright, scale })
    // a browser on a computer takes no notice of it. The full interface keeps no margins for a screen's edges: the browser does
    const drawn = form === 'phone' ? PHONE : form === 'full' && coarse.matches ? Math.min(1, innerWidth * scale / FULL) : undefined
    const content = (drawn === undefined ? whole : whole.replace('initial-scale=1', `initial-scale=${drawn}, minimum-scale=${drawn}, maximum-scale=${drawn}`)).replace(form === 'full' ? ', viewport-fit=cover' : '', '')
    if (page && page.content !== content) page.content = content
    const root = document.documentElement
    root.dataset['form'] = form
    root.toggleAttribute('data-mobile', form !== 'full')
    root.toggleAttribute('data-finger', finger)
    root.toggleAttribute('data-upright', upright)
  }
  look()
  addEventListener('resize', look)
  visualViewport?.addEventListener('resize', look)
  coarse.addEventListener('change', look)
  onSettings(look)
}
