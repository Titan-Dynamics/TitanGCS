// The app's script in the frame of a plugin's page (Screen.tsx); the plugin may add one of its own (`run`). The app sends the theme's tokens, the plugin's CSS and HTML and its
// changes; this puts them in, without anything that could run or leave, and tells the app what is pressed. Plain JavaScript: it is
// loaded as it is, by its address.
(() => {
  const BASE = `
:root{--k:var(--tk-surface-window);--p1:var(--tk-surface-panel);--p2:var(--tk-surface-card);--p3:var(--tk-surface-control);--p4:var(--tk-surface-strong);--sep:var(--tk-surface-separator);
--t1:var(--tk-text-primary);--t2:var(--tk-text-secondary);--t3:var(--tk-text-tertiary);--cy:var(--tk-accent-color);--on-cy:var(--tk-accent-text);
--gn:var(--tk-status-good);--yl:var(--tk-status-caution);--rd:var(--tk-status-warning);--on:var(--tk-text-onStatus);--line:var(--tk-outline-control);--line-card:var(--tk-outline-card);
--r2:var(--tk-radius-small);--r3:var(--tk-radius-medium);--r4:var(--tk-radius-large);--font:var(--tk-font-body);--mono:var(--tk-font-mono)}
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{background:var(--k);color:var(--t1);font:13px/1.45 var(--font),system-ui,sans-serif;padding:16px 20px;overflow:auto;-webkit-font-smoothing:antialiased}
h1{font-size:20px;margin:0 0 12px}h2{font-size:15px;margin:0 0 8px}h3{font-size:12px;margin:0 0 6px;color:var(--t2);text-transform:uppercase;letter-spacing:.06em}
p{margin:0 0 8px}
button{font:inherit;color:var(--t1);background:var(--p3);border:1px solid var(--line);border-radius:var(--r2);padding:6px 12px;cursor:pointer}
button:hover{background:var(--p4)}button:disabled{opacity:.45;cursor:default}
button.primary{background:var(--cy);color:var(--on-cy);border-color:transparent}button.danger{background:var(--rd);color:var(--on);border-color:transparent}
input,select,textarea{font:inherit;color:var(--t1);background:var(--p3);border:1px solid var(--line);border-radius:var(--r2);padding:5px 8px}
/* a dropdown is the app's too: its own arrow, drawn in the text's second color at its right */
select{appearance:none;padding-right:28px;cursor:pointer;background-color:var(--p3);background-repeat:no-repeat;background-size:5px 5px;background-position:right 15px top 50%,right 10px top 50%;
background-image:linear-gradient(45deg,transparent calc(50% - .8px),var(--t2) calc(50% - .8px),var(--t2) calc(50% + .8px),transparent calc(50% + .8px)),linear-gradient(-45deg,transparent calc(50% - .8px),var(--t2) calc(50% - .8px),var(--t2) calc(50% + .8px),transparent calc(50% + .8px))}
/* a checkbox is the app's: its box, and its tick in the accent's text color */
input[type=checkbox]{appearance:none;width:16px;height:16px;margin:0;padding:0;border:0;border-radius:var(--tk-radius-tiny);background:var(--p3);flex:none;cursor:pointer;vertical-align:middle;display:inline-grid;place-content:center}
input[type=checkbox]::after{content:'';width:9px;height:5px;margin-top:-2px;border:solid var(--on-cy);border-width:0 0 2.5px 2.5px;rotate:-45deg;opacity:0}
input[type=checkbox]:checked{background:var(--cy)}input[type=checkbox]:checked::after{opacity:1}input[type=checkbox]:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--cy);outline-offset:1px}
table{border-collapse:collapse;width:100%}th{color:var(--t3);font-weight:500;text-align:left}th,td{padding:5px 10px 5px 0;border-bottom:1px solid var(--sep)}
.card{background:var(--p2);border:1px solid var(--line-card);border-radius:var(--r4);padding:12px 14px}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.col{display:flex;flex-direction:column;gap:8px}.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}.grow{flex:1}
.n{font-family:var(--mono),ui-monospace,monospace;font-variant-numeric:tabular-nums}.big{font-size:26px;font-weight:600}
.t2{color:var(--t2)}.t3{color:var(--t3)}.gn{color:var(--gn)}.yl{color:var(--yl)}.rd{color:var(--rd)}.cy{color:var(--cy)}`
  const sheet = (css) => {
    const s = new CSSStyleSheet()
    try { s.replaceSync(css) } catch { /* the plugin's, wrong */ }
    return s
  }
  const own = sheet('')
  document.adoptedStyleSheets = [sheet(BASE), own]

  const OUT = /^(script|style|iframe|frame|object|embed|link|meta|base|portal)$/
  const ADDRESS = /^(href|src|srcset|action|formaction|xlink:href|ping|poster|data)$/
  /** HTML as nodes, without what runs, what loads from elsewhere and what leads away. */
  const made = (html) => {
    const t = document.createElement('template')
    t.innerHTML = String(html)
    const styles = []
    for (const el of [...t.content.querySelectorAll('*')]) {
      if (OUT.test(el.localName)) { el.remove(); continue }
      for (const a of [...el.attributes]) {
        const name = a.name.toLowerCase()
        if (name.startsWith('on') || (ADDRESS.test(name) && !/^(#|data:image\/(png|jpeg|gif|webp);)/i.test(a.value.trim()))) el.removeAttribute(a.name)
        // as a property, which the page's policy allows where it does not allow the attribute
        else if (name === 'style') { styles.push([el, a.value]); el.removeAttribute(a.name) }
      }
    }
    for (const [el, text] of styles) el.style.cssText = text
    return t.content
  }
  const change = (patch) => {
    for (const [selector, to] of Object.entries(patch ?? {})) {
      let found
      try { found = document.querySelectorAll(selector) } catch { continue }
      for (const el of found) {
        if (typeof to === 'string') { el.textContent = to; continue }
        if (to.text !== undefined) el.textContent = to.text
        if (to.html !== undefined) el.replaceChildren(made(to.html))
        if (to.value !== undefined && 'value' in el && el.value !== to.value && el !== document.activeElement) el.value = to.value
        if (to.class !== undefined) el.className = to.class
        for (const [name, value] of Object.entries(to.attr ?? {})) {
          const n = name.toLowerCase()
          if (n.startsWith('on') || ADDRESS.test(n) || n === 'style') continue
          if (value === null) el.removeAttribute(name)
          else el.setAttribute(name, value)
        }
      }
    }
  }
  // The plugin's own script for its page (`screen.page(html, css, script)`): a file of the plugin, run once in this frame, which has
  // no origin: nothing of the app is in its reach. It talks with the plugin's worker through `plugin`.
  let ran = false
  const run = (src) => {
    if (ran) return
    ran = true
    const s = document.createElement('script')
    s.type = 'module'
    s.src = src
    document.head.append(s)
  }
  const heard = new Set(), drawn = new Set()
  // what the worker said before the script listened waits for it
  let waiting = []
  const hear = (data) => {
    if (!heard.size) { if (waiting.length < 200) waiting.push(data); return }
    for (const cb of heard) cb(data)
  }
  window.plugin = Object.freeze({
    /** to the plugin's worker: `screen.onMessage` there */
    send: (data) => { parent.postMessage({ tgcs: 1, event: { name: '', type: 'message', message: data, data: {} } }, '*') },
    /** what the worker sent with `screen.send` */
    onMessage: (cb) => {
      heard.add(cb)
      const was = waiting
      waiting = []
      for (const data of was) cb(data)
      return () => { heard.delete(cb) }
    },
    /** after `screen.page` put other HTML in: what the script found in the page is gone */
    onRender: (cb) => { drawn.add(cb); return () => { drawn.delete(cb) } },
  })
  // `page`: which loading of this frame says so, for the app to tell a second saying of it from a page that loaded anew
  const loaded = Math.random()
  const ready = () => parent.postMessage({ tgcs: 1, ready: true, page: loaded }, '*')
  addEventListener('message', (e) => {
    const m = e.data
    if (e.source !== parent || !m || m.tgcs !== 1) return
    // the app did not hear that this page is ready (it was made out of sight): said again
    if (m.hello) return ready()
    if (m.vars) for (const [name, value] of Object.entries(m.vars)) document.documentElement.style.setProperty(name, value)
    if (m.css !== undefined) own.replaceSync(String(m.css))
    if (m.html !== undefined) {
      document.body.replaceChildren(made(m.html))
      for (const cb of drawn) cb()
    }
    if (m.script) run(m.script)
    if (m.patch) change(m.patch)
    if (m.release) lost()
    if (m.message !== undefined) hear(m.message)
  })
  const isField = (el) => el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
  const tell = (el, event) => parent.postMessage({ tgcs: 1, event: { name: el.dataset.on, ...event, data: { ...el.dataset } } }, '*')
  // The frame may not send a form anywhere, and is not told of one that is tried: a press on its button, or Enter in one of its
  // fields, is told as the form's `submit`, with what its fields hold, once they are as the form wants them.
  const send = (form) => {
    const el = form.closest('[data-on]')
    if (!el || !form.reportValidity()) return
    tell(el, { type: 'submit', fields: Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)])) })
    // one that is for the next thing to send (`data-reset`) is emptied, and stays where the typing is
    if (form.dataset.reset !== undefined) form.reset()
  }
  document.addEventListener('submit', (e) => e.preventDefault())
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || !e.target.form) return
    e.preventDefault()
    send(e.target.form)
  })
  for (const type of ['click', 'input', 'change']) {
    document.addEventListener(type, (e) => {
      const at = e.target instanceof Element ? e.target : null
      const button = type === 'click' ? at?.closest('button, input[type="submit"]') : null
      if (button?.form && button.type === 'submit') {
        e.preventDefault()
        return send(button.form)
      }
      const el = at?.closest('[data-on]')
      if (!el) return
      const field = isField(at) && !/^(button|submit|reset)$/.test(at.type)
      // a field tells of itself as it changes, not of each press on it
      if (type === 'click' && field) return
      tell(el, { type, ...(field && { value: at.value }), ...(field && /^(checkbox|radio)$/.test(at.type) && { checked: at.checked }) })
    })
  }
  // A pointer that went down in the page and is let go over the app: the frame is told nothing of that. What was pressed is told
  // that the pointer is lost, as it is when the system takes one away, so that what is held or dragged ends.
  let down = null
  document.addEventListener('pointerdown', (e) => { down = { el: e.target, id: e.pointerId, kind: e.pointerType } }, true)
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, (e) => { if (e.isTrusted) down = null }, true)
  const lost = () => {
    if (!down) return
    const { el, id, kind } = down
    down = null
    ;(el instanceof Node && el.isConnected ? el : document).dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: id, pointerType: kind }))
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', ready)
  else ready()
})()
