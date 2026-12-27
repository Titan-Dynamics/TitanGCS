/**
 * Every element of the page is made here in place of React's own function (`jsxImportSource`, apps' build), which is where its
 * texts are translated: no component has to ask for it, and none can forget. In English nothing is looked at.
 */
import { Fragment, type ReactNode } from 'react'
import { language, t } from '@tgcs/i18n'

type Props = Record<string, unknown>
/** What a person hears or sees of an attribute. A tooltip's text is an element of its own (components/Tooltip.tsx). */
const said = ['aria-label', 'placeholder', 'title', 'alt'] as const
/** A program's own text and what a person writes stay as they are, and what says so with HTML's own `translate="no"`. */
const kept = new Set<unknown>(['pre', 'code', 'textarea', 'style', 'script'])
const texts = (x: ReactNode): ReactNode => (typeof x === 'string' ? t(x) : Array.isArray(x) && x.some((c) => typeof c === 'string') ? x.map((c: ReactNode) => (typeof c === 'string' ? t(c) : c)) : x)

export function translate(type: unknown, props: Props): Props {
  if (language() === 'en-US' || (typeof type !== 'string' && type !== Fragment) || kept.has(type) || props['translate'] === 'no') return props
  let to = props
  const children = texts(props['children'] as ReactNode)
  if (children !== props['children']) to = { ...to, children }
  for (const name of said) {
    const text = props[name]
    if (typeof text !== 'string') continue
    const own = t(text)
    if (own !== text) to = { ...to, [name]: own }
  }
  return to
}
