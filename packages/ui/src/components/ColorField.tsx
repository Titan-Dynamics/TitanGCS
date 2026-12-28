import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { hex, readColor } from '@tgcs/core/theme/color.ts'
import { fieldClass, type FieldLook } from './Field.tsx'
import { cx } from './cx.ts'

/** #RRGGBB of what was typed: F00, #F00, FF0000, #ff0000 or a color's name; undefined for anything else. */
export function typedColor(text: string): string | undefined {
  const c = readColor(text) ?? readColor(`#${text.trim()}`)
  return c && hex(c)
}
/**
 * A color, picked from its swatch or typed as hex. It is given once: as the picker closes, on Enter or on leaving the field, and
 * not with every color passed on the way. Escape puts back what was there.
 */
export function ColorField({ value, onChange, disabled, width, onCard, small, changed, 'aria-label': label }: FieldLook & {
  /** #RRGGBB */
  value: string
  onChange(value: string): void
  disabled?: boolean
  width?: number | string
  'aria-label': string
}) {
  const [draft, setDraft] = useState<string>()
  const swatch = useRef<HTMLInputElement>(null), latest = useRef(onChange)
  const text = draft ?? value, color = typedColor(text), bad = color === undefined
  useEffect(() => { latest.current = onChange }, [onChange])
  // the page's own `change`, which comes as the picker closes: React's onChange is its `input`, which comes with each color passed
  useEffect(() => {
    const el = swatch.current!
    const passed = () => setDraft(el.value.toUpperCase())
    const closed = () => {
      setDraft(undefined)
      latest.current(el.value.toUpperCase())
    }
    el.addEventListener('input', passed)
    el.addEventListener('change', closed)
    return () => {
      el.removeEventListener('input', passed)
      el.removeEventListener('change', closed)
    }
  }, [])
  // not while it is open, which would move its picker
  useEffect(() => { if (draft === undefined) swatch.current!.value = value.toLowerCase() }, [draft, value])
  const commit = () => {
    if (draft === undefined) return
    setDraft(undefined)
    if (color !== undefined && color !== value) onChange(color)
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !bad) commit()
    else if (e.key === 'Escape' && draft !== undefined) {
      e.preventDefault() // the first Escape is the field's, not the window's around it
      e.stopPropagation()
      setDraft(undefined)
    }
  }
  return (
    <span className={cx(fieldClass({ onCard, small, changed }, 'color', bad && 'bad', disabled && 'off'))} style={{ width }}>
      <input ref={swatch} type="color" aria-label={label} disabled={disabled} />
      <input type="text" className="n" aria-label={`${label}, hex`} autoComplete="off" spellCheck={false} disabled={disabled} value={text} aria-invalid={bad}
        onChange={(e) => setDraft(e.target.value)} onKeyDown={keys} onFocus={(e) => e.target.select()} onBlur={commit} />
    </span>
  )
}
