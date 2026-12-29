/** A plugin's own page, wherever it is shown. */
import { useEffect, useMemo, useRef } from 'react'
import type { PageEvent } from '@tgcs/plugins'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { tokenVar } from '@tgcs/core/theme/index.ts'
import { useTokens } from '../theme/tokens.ts'
import helper from './page.js?url'
import { onPatch, press, type Contribution } from './store.ts'

interface Held { title: string; onEvent: Callback }
// made as the first page is shown: there is no `location` where this is only read (the tests)
let frameDoc: string | undefined
const FRAME = (): string => (frameDoc ??= `<!doctype html><meta charset="utf-8"><script src="${new URL(helper, location.href).href}"></script>`)
/**
 * A tab's, a page's or a screen's own page (`c` is which): the plugin's HTML and CSS in a frame that is no part of the app: it has no origin, so nothing of the app's is in its reach, and the
 * only script in it is ours (page.js), which puts the page in, tells what is pressed and takes out what could run. The plugin's code stays in its worker.
 */
export function PageView({ c, page }: { c: Contribution; page: { html: string; css: string } }) {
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
        send({ vars: now.current.vars, css: now.current.page.css, html: now.current.page.html })
        shown()
      } else if (e.data.event) press(now.current.c, (now.current.c.value as Held).onEvent, e.data.event)
    }
    window.addEventListener('message', take)
    const off = onPatch(c.plugin, `${c.kind}:${c.key}`, (patch) => { send({ patch }) })
    return () => {
      window.removeEventListener('message', take)
      off()
    }
  }, [c.plugin, c.kind, c.key])
  useEffect(() => { send({ css: page.css, html: page.html }) }, [page])
  useEffect(() => { send({ vars }) }, [vars])
  return <iframe ref={frame} className="pl-page" title={(c.value as Held).title} sandbox="allow-scripts" srcDoc={FRAME()} />
}
