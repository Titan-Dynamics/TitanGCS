/** A plugin's own page, wherever it is shown. */
import { useEffect, useMemo, useRef } from 'react'
import type { PageEvent } from '@tgcs/plugins'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { tokenVar } from '@tgcs/core/theme/index.ts'
import { useTokens } from '../theme/tokens.ts'
import helper from './page.js?url'
import { inBrowser } from '../stores/browser.ts'
import { onPatch, onTold, press, usePlugins, type Contribution } from './store.ts'

interface Held { title: string; onEvent: Callback }
// made as the first page is shown: there is no `location` where this is only read (the tests)
let frameDoc: string | undefined
const FRAME = (): string => (frameDoc ??= `<!doctype html><meta charset="utf-8"><script src="${new URL(helper, location.href).href}"></script>`)
/**
 * A tab's, a page's or a screen's own page (`c` is which): the plugin's HTML and CSS in a frame that is no part of the app: it has no origin, so nothing of the app's is in its reach, and the
 * only script in it is ours (page.js), which puts the page in, tells what is pressed and takes out what could run. The plugin's code stays in its worker.
 */
const hex = (text: string): string => [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('')
/**
 * Where a plugin's page is, and its files beside it: an origin of the plugin's own (main/protocols.ts), which the desktop app answers.
 * Undefined for a plugin that came with the app, and in a browser: there the page has no origin at all, and no script of its own.
 */
export function pageOrigin(main: string, manifestMain: string, app = location.href): { origin: string; root: string } | undefined {
  if (inBrowser || !URL.canParse(main)) return undefined
  const at = new URL(main), tail = `/${manifestMain.split('/').map(encodeURIComponent).join('/')}`
  if (at.origin !== new URL(app).origin || !at.pathname.startsWith('/plugins/') || !at.pathname.endsWith(tail)) return undefined
  const folder = decodeURIComponent(at.pathname.slice('/plugins/'.length, -tail.length))
  return folder ? { origin: `app://plugin-${hex(folder)}`, root: at.href.slice(0, at.href.length - tail.length + 1) } : undefined
}
/** A page's script is a file of its plugin, by its address at the page's origin; and nothing else. */
const scriptOf = (page: { script?: string }, at: { origin: string; root: string } | undefined): string | undefined =>
  page.script && at && page.script.startsWith(at.root) ? `${at.origin}/${page.script.slice(at.root.length)}` : undefined
export function PageView({ c, page }: { c: Contribution; page: { html: string; css: string; script?: string } }) {
  const frame = useRef<HTMLIFrameElement>(null), ready = useRef(false), loaded = useRef<number>(undefined)
  const file = usePlugins((s) => s.plugins.find((p) => p.id === c.plugin))
  const at = useMemo(() => file && pageOrigin(file.main, file.manifest.main), [file?.main, file?.manifest.main])
  // what of this computer the page may ask the browser for: what the plugin's permissions name, which the app holds it to (main/security.ts)
  const allow = at ? ['microphone', 'camera'].filter((p) => file?.manifest.permissions.includes(p as never)).join('; ') : ''
  const where = useRef(at)
  where.current = at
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
    const take = (e: MessageEvent<{ tgcs?: number; ready?: boolean; page?: number; event?: PageEvent } | null>) => {
      if (e.source !== frame.current?.contentWindow || e.data?.tgcs !== 1) return
      if (e.data.ready) {
        // said twice by the same page (by itself, and when asked below): it has everything already
        if (ready.current && e.data.page === loaded.current) return
        loaded.current = e.data.page
        ready.current = true
        send({ vars: now.current.vars, css: now.current.page.css, html: now.current.page.html, script: scriptOf(now.current.page, where.current) })
        shown()
      } else if (e.data.event) press(now.current.c, (now.current.c.value as Held).onEvent, e.data.event)
    }
    window.addEventListener('message', take)
    // A page made out of sight (a tab that is not the open one: fly/pages.tsx) has its frame, which loads and says it is ready, and
    // no effect to hear it until it is shown. It is asked to say so again; one that has not loaded yet says it by itself.
    if (!ready.current) frame.current?.contentWindow?.postMessage({ tgcs: 1, hello: true }, '*')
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
  useEffect(() => { send({ css: page.css, html: page.html, script: scriptOf(page, where.current) }) }, [page])
  useEffect(() => { send({ vars }) }, [vars])
  // its own origin, where it has one: `allow-same-origin` is that origin, never the app's
  if (at) return <iframe ref={frame} className="pl-page" title={(c.value as Held).title} sandbox="allow-scripts allow-same-origin" allow={allow || undefined} src={`${at.origin}/__page?helper=${encodeURIComponent(new URL(helper, location.href).href)}`} />
  return <iframe ref={frame} className="pl-page" title={(c.value as Held).title} sandbox="allow-scripts" srcDoc={FRAME()} />
}
