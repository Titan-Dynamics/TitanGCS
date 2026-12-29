/** A plugin's own page, wherever it is shown. */
import { useEffect, useMemo, useRef } from 'react'
import type { PageEvent } from '@tgcs/plugins'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { tokenVar } from '@tgcs/core/theme/index.ts'
import { useTokens } from '../theme/tokens.ts'
import helper from './page.js?url'
import { onPatch, onTold, press, type Contribution } from './store.ts'

interface Held { title: string; onEvent: Callback }
// made as the first page is shown: there is no `location` where this is only read (the tests)
let frameDoc: string | undefined
const FRAME = (): string => (frameDoc ??= `<!doctype html><meta charset="utf-8"><script src="${new URL(helper, location.href).href}"></script>`)
/**
 * A tab's, a page's or a screen's own page (`c` is which): the plugin's HTML and CSS in a frame that is no part of the app: it has no origin, so nothing of the app's is in its reach, and the
 * only script in it is ours (page.js), which puts the page in, tells what is pressed and takes out what could run. The plugin's code stays in its worker.
 */
/** A page's script is a file of a plugin, and nothing else. */
const scriptOf = (page: { script?: string }): string | undefined => {
  if (!page.script) return undefined
  try {
    const url = new URL(page.script)
    return url.origin === location.origin && url.pathname.startsWith('/plugins/') ? url.href : undefined
  } catch {
    return undefined
  }
}
export function PageView({ c, page }: { c: Contribution; page: { html: string; css: string; script?: string } }) {
  const frame = useRef<HTMLIFrameElement>(null), ready = useRef(false)
  const tokens = useTokens((s) => s.all)
  const vars = useMemo(() => Object.fromEntries(Object.entries(tokens).map(([name, value]) => [tokenVar(name), String(value)])), [tokens])
  const now = useRef({ vars, page, c })
  now.current = { vars, page, c }
  const send = (m: object) => { if (ready.current) frame.current?.contentWindow?.postMessage({ tgcs: 1, ...m }, '*') }
  useEffect(() => {
    // what the plugin changed while the page was out of sight never came to it: it is told, to draw the page as things are now
    const shown = () => { press(now.current.c, (now.current.c.value as Held).onEvent, { name: '', type: 'show', data: {} } satisfies PageEvent) }
    // a tab that was open is kept, and opened again without its frame loading anew
    if (ready.current) shown()
    const take = (e: MessageEvent<{ tgcs?: number; ready?: boolean; event?: PageEvent } | null>) => {
      if (e.source !== frame.current?.contentWindow || e.data?.tgcs !== 1) return
      if (e.data.ready) {
        ready.current = true
        send({ vars: now.current.vars, css: now.current.page.css, html: now.current.page.html, script: scriptOf(now.current.page) })
        shown()
      } else if (e.data.event) press(now.current.c, (now.current.c.value as Held).onEvent, e.data.event)
    }
    window.addEventListener('message', take)
    // a pointer that went down in the page and is let go over the app: the frame hears nothing of that, and is told
    const released = () => { send({ release: true }) }
    window.addEventListener('pointerup', released, true)
    window.addEventListener('pointercancel', released, true)
    const off = onPatch(c.plugin, `${c.kind}:${c.key}`, (patch) => { send({ patch }) })
    const offTold = onTold(c.plugin, `${c.kind}:${c.key}`, (message) => { send({ message }) })
    return () => {
      window.removeEventListener('message', take)
      window.removeEventListener('pointerup', released, true)
      window.removeEventListener('pointercancel', released, true)
      off()
      offTold()
    }
  }, [c.plugin, c.kind, c.key])
  useEffect(() => { send({ css: page.css, html: page.html, script: scriptOf(page) }) }, [page])
  useEffect(() => { send({ vars }) }, [vars])
  return <iframe ref={frame} className="pl-page" title={(c.value as Held).title} sandbox="allow-scripts" srcDoc={FRAME()} />
}
