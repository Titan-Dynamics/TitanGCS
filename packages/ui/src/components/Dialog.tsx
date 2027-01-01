import './Dialog.css'
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useLeave } from '../theme/motion.ts'
import { can } from '../stores/browser.ts'
import { useForm } from '../stores/form.ts'
import { Button, IconButton, WriteButton, type ButtonProps } from './Button.tsx'
import { Checkbox } from './Checkbox.tsx'
import { Field } from './Field.tsx'
import { ProgressBar } from './ProgressBar.tsx'
import { InWindow } from './window-context.ts'

/** Sent to the <dialog> of a window that is not modal, to bring it back into view. */
export const RAISE = 'tgcs-raise'

export interface DialogProps {
  title: string
  /** quieter, beside the title */
  subtitle?: ReactNode
  /** at the right of the title's line, before the close button */
  end?: ReactNode
  /** Escape and the close button. Without it the window can only be left through its own buttons. */
  onClose?: (() => void) | undefined
  /** a button beside the close one that moves the window into one of its own */
  onPopOut?: (() => void) | undefined
  children?: ReactNode
  /** the buttons: the main one first */
  footer?: ReactNode
  width?: number | string
  /** For a window that is not modal: how high it first is. With it the window is made larger and smaller by its corner, and what is in it fills it. */
  height?: number | string
  /** false: the page behind stays usable, and the window is moved by its title */
  modal?: boolean
  /** How many steps down and to the right of the middle a window that is not modal opens: one for each that is open already. */
  step?: number
  /** for a question: announced at once by screen readers */
  alert?: boolean
  /** without the line that has its title and the close button: the title only names it */
  bare?: boolean
  /** a press beside it closes it too */
  dismiss?: boolean
  onKeyDown?: (e: KeyboardEvent<HTMLDialogElement>) => void
}
/** a step, in px */
const STEP = 24

/**
 * A window. It is open while it is rendered. The browser's own <dialog> keeps the focus in a modal one, puts it back
 * afterwards and makes the rest inert. A press on the scrim does nothing, unless it is to (`dismiss`).
 */
export function Dialog({ title, subtitle, end, onClose, onPopOut, children, footer, width = 520, height, modal = true, step = 0, alert, bare, dismiss, onKeyDown }: DialogProps) {
  const el = useRef<HTMLDialogElement>(null)
  const name = useId()
  const form = useForm((s) => s.form)
  // on a phone a window that is not modal is a page of its own, left with Back
  const page = !modal && form === 'phone'
  // to the bar at the left, where there is one
  const held = useContext(InWindow), bar = !modal && form === 'full' ? held : undefined
  useEffect(() => bar?.named(title), [bar, title])
  // a page of its own is the screen's size
  const sized = !modal && !page && height !== undefined
  // In the middle, also as what is in it comes and makes it larger, until it is first pressed: from then on it stays where it is
  const [pos, setPos] = useState<{ x: number; y: number }>()
  const stay = () => {
    const d = el.current!
    if (!pos) setPos({ x: d.offsetLeft, y: d.offsetTop })
    return pos ?? { x: d.offsetLeft, y: d.offsetTop }
  }
  const drag = useRef<{ dx: number; dy: number }>(undefined)
  // beside it, on the scrim, which is the window's own to the browser: only a press that began and ended there closes it
  const beside = (e: { clientX: number; clientY: number; currentTarget: Element; target: EventTarget }): boolean => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  }
  const pressed = useRef(false)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useLeave(el, 'window')
  useLayoutEffect(() => {
    const d = el.current
    if (!d) return
    const back = document.activeElement
    let leaving = false
    // Chromium may close a dialog whatever its cancel event was told, when Escape is pressed twice
    const closed = () => !leaving && close.current?.()
    d.addEventListener('close', closed)
    if (modal) d.showModal()
    else d.show()
    // showModal picks the first control, the close button; a window starts at what it asks for
    ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus()
    // the main button has the focus from the start: its outline is for who goes through the window by keys (Dialog.css)
    d.addEventListener('keydown', (e) => { if (e.key === 'Tab') d.dataset['tabbed'] = '' })
    return () => {
      leaving = true
      d.close()
      if (back instanceof HTMLElement && back.isConnected) back.focus()
    }
  }, [modal])
  // the corner one is made larger by goes with the mouse only where the opposite one stays
  useLayoutEffect(() => {
    if (sized && el.current) setPos({ x: el.current.offsetLeft, y: el.current.offsetTop })
  }, [sized])
  // one that grew past the bottom moves up
  const placed = pos !== undefined && !sized
  useEffect(() => {
    const d = el.current
    if (!placed || !d) return
    let high = d.offsetHeight
    const o = new ResizeObserver(() => {
      const was = high
      high = d.offsetHeight
      setPos((p) => (p && high > was && p.y + was <= window.innerHeight ? { x: p.x, y: Math.max(16, Math.min(p.y, window.innerHeight - high - 16)) } : p))
    })
    o.observe(d)
    return () => o.disconnect()
  }, [placed])
  // A window that is not modal stays where it can be reached: a smaller app keeps its title on the screen, and one asked
  // for again while open (WindowHost's showNode sends it RAISE) is shown whole, wherever it was left, and has the focus
  useEffect(() => {
    const d = el.current
    if (modal || !d) return
    const reachable = () => setPos((p) => p && { x: Math.max(0, Math.min(p.x, window.innerWidth - 80)), y: Math.max(0, Math.min(p.y, window.innerHeight - 40)) })
    const raise = () => {
      if (!d.open) d.show()
      const { offsetWidth: w, offsetHeight: h } = d
      setPos((p) => p && { x: Math.max(0, Math.min(p.x, window.innerWidth - w - 16)), y: Math.max(0, Math.min(p.y, window.innerHeight - h - 16)) })
      ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus()
    }
    window.addEventListener('resize', reachable)
    d.addEventListener(RAISE, raise)
    return () => {
      window.removeEventListener('resize', reachable)
      d.removeEventListener(RAISE, raise)
    }
  }, [modal])

  const move = (e: PointerEvent<HTMLElement>) => {
    if (drag.current) setPos({ x: Math.max(0, Math.min(window.innerWidth - 80, e.clientX - drag.current.dx)), y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - drag.current.dy)) })
  }
  const wide = typeof width === 'number' ? `${width}px` : width
  const place = modal ? {} : pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto', margin: 0 }
    // twice the step, as half of it goes to the other side; a wide one goes no farther than it has room for
    : { left: `max(0px, min(${step * STEP * 2}px, 100vw - 32px - ${wide}))`, top: step * STEP * 2 }
  return (
    <dialog
      ref={el} data-part="dialog" className={modal ? 'win' : sized ? 'win free sized' : 'win free'} style={{ width, ...(sized ? { height } : {}), ...place, ...(step && !page ? { maxHeight: `calc(100vh - ${32 + step * STEP * 2}px)` } : {}) }} tabIndex={-1} onPointerDownCapture={modal ? undefined : stay}
      role={alert ? 'alertdialog' : undefined} {...(bare ? { 'aria-label': title } : { 'aria-labelledby': name })}
      {...(dismiss && { onPointerDown: (e) => { pressed.current = beside(e) }, onClick: (e) => { if (pressed.current && beside(e)) onClose?.() } })}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose?.()
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault()
          e.stopPropagation()
          onClose?.()
        }
      }}
    >
      {!bare && <header
        className="wt" data-part="dialog-title"
        onPointerDown={(e) => {
          if (modal || page || (e.target as Element).closest('button,.fld')) return
          const { x, y } = stay()
          drag.current = { dx: e.clientX - x, dy: e.clientY - y }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={move} onPointerUp={() => {
          drag.current = undefined
        }}
      >
        {page && onClose && <IconButton icon="left" iconSize={22} label="Back" onClick={onClose} />}
        <h2 className="h2 el" id={name}>{title}</h2>
        {subtitle !== undefined && <span className="s12 t2 el">{subtitle}</span>}
        <span className="grow" />
        {end}
        {bar && <IconButton icon="minus" label="Minimize" onClick={bar.minimize} />}
        {onPopOut && form === 'full' && can.windows && <IconButton icon="pop" label="Pop Out" onClick={onPopOut} />}
        {onClose && !page && <IconButton icon="x" label="Close" onClick={onClose} />}
      </header>}
      {children !== undefined && <div className="wb">{children}</div>}
      {footer !== undefined && <footer className="wf">{footer}</footer>}
    </dialog>
  )
}

/** TP's message boxes copy their text on Ctrl+C. */
const copyKeys = (title: string, text: string, copy: ((text: string) => void) | undefined) => (e: KeyboardEvent) => {
  if (!copy || e.key.toLowerCase() !== 'c' || !(e.ctrlKey || e.metaKey) || window.getSelection()?.toString()) return
  e.preventDefault()
  copy(`${title}\n${text}`)
}

export interface ConfirmDialogProps {
  title: string
  text: string
  /** what the main button does, by name: "Arm", "Write" */
  action: string
  cancel?: string
  danger?: boolean
  /** TP's "Show me again" tick (Common.MessageShowAgain) */
  askAgain?: boolean
  onAnswer(yes: boolean, again: boolean): void
  copy?: ((text: string) => void) | undefined
}
export function ConfirmDialog({ title, text, action, cancel = 'Cancel', danger, askAgain, onAnswer, copy }: ConfirmDialogProps) {
  const [again, setAgain] = useState(true)
  return (
    <Dialog
      title={title} width={420} alert onClose={() => onAnswer(false, true)} onKeyDown={copyKeys(title, text, copy)}
      footer={<>
        {/* Enter does not press a dangerous one by itself */}
        {action === 'Write' ? <WriteButton data-autofocus={danger ? undefined : true} onClick={() => onAnswer(true, again)} />
          : <Button variant={danger ? 'danger' : 'primary'} data-autofocus={danger ? undefined : true} onClick={() => onAnswer(true, again)}>{action}</Button>}
        <Button data-autofocus={danger ? true : undefined} onClick={() => onAnswer(false, true)}>{cancel}</Button>
        <span className="grow" />
        {askAgain && <Checkbox small checked={again} onChange={setAgain}>Show me again</Checkbox>}
      </>}
    >
      {/* a question that its title asks whole has no more to say, and no room for it */}
      {text ? <p className="msg-text">{text}</p> : undefined}
    </Dialog>
  )
}

export interface PromptDialogProps {
  title: string
  label: string
  value?: string
  placeholder?: string
  action?: string
  /** why the text cannot be used, or undefined when it can */
  check?: ((text: string) => string | undefined) | undefined
  onAnswer(text: string | null): void
}
export function PromptDialog({ title, label, value = '', placeholder, action = 'OK', check, onAnswer }: PromptDialogProps) {
  const [text, setText] = useState(value)
  const error = check?.(text)
  return (
    <Dialog
      title={title} width={420} onClose={() => onAnswer(null)}
      footer={<>
        <Button variant="primary" disabled={error !== undefined} onClick={() => onAnswer(text)}>{action}</Button>
        <Button onClick={() => onAnswer(null)}>Cancel</Button>
      </>}
    >
      <div className="col g4">
        <span className="cap">{label}</span>
        <Field
          onCard aria-label={label} value={text} onChange={setText} placeholder={placeholder} error={text === value ? undefined : error} data-autofocus
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || error !== undefined) return
            // the same press would go on to the button that has the focus once this is closed
            e.preventDefault()
            onAnswer(text)
          }}
        />
        {error !== undefined && text !== value && <span className="s11 rd">{error}</span>}
      </div>
    </Dialog>
  )
}

export interface MessageDialogProps {
  title: string
  text: string
  onClose(): void
  /** what the Copy button puts on the clipboard; TP adds the build's version to an error */
  copyText?: string | undefined
  copy?: ((text: string) => void) | undefined
}
export function MessageDialog({ title, text, onClose, copyText, copy }: MessageDialogProps) {
  return (
    <Dialog
      title={title} width={460} alert onClose={onClose} onKeyDown={copyKeys(title, text, copy)}
      footer={<>
        <Button variant="primary" data-autofocus onClick={onClose}>OK</Button>
        {copy && copyText !== undefined && <Button onClick={() => copy(copyText)}>Copy</Button>}
      </>}
    >
      <p className="msg-text">{text}</p>
    </Dialog>
  )
}

export interface ProgressDialogProps {
  title: string
  subtitle?: ReactNode
  /** 0 to 100, or -1 */
  percent: number
  /** what is counted: "812 of 1,284" */
  text?: ReactNode
  /** figures under the bar */
  facts?: { name: string; value: ReactNode }[]
  onCancel?: ButtonProps['onClick'] & (() => void)
}
/** The one loading window: connecting, parameters, missions, logs, firmware. */
export function ProgressDialog({ title, subtitle, percent, text, facts, onCancel }: ProgressDialogProps) {
  return (
    <Dialog title={title} subtitle={subtitle} onClose={onCancel}>
      <div className="col g6">
        <div className="fx" style={{ alignItems: 'baseline' }} aria-live="polite">
          <span className="t2 grow el">{text}</span>
          {percent >= 0 && <span className="n s24">{Math.round(percent)}%</span>}
        </div>
        <ProgressBar label={title} value={percent} large />
      </div>
      {facts && facts.length > 0 && (
        <div className="fx g24 nw">
          {facts.map((f) => <div className="col" key={f.name}><span className="n" style={{ fontSize: 18, fontWeight: 500 }}>{f.value}</span><span className="cap">{f.name}</span></div>)}
        </div>
      )}
    </Dialog>
  )
}
