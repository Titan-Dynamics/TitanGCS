import { app, BrowserWindow } from 'electron'
import icon from '../../resources/icon.svg'
import { underTest } from './errors.ts'
import type { Splash } from './start-update.ts'

/** its width, the room round what is in it and that between any two of its parts, in px. It is as high as what it says needs */
const WIDE = 320, ROUND = 28, BETWEEN = 16
/** as it opens: with the icon, a text, the bar and Skip */
const HIGH = ROUND + 84 + BETWEEN + 20 + BETWEEN + 4 + BETWEEN + 26 + ROUND

/** In the theme's own two colors, as the main window is until its page is there. */
const page = ({ ground, text }: { ground: string; text: string }) => `<!doctype html><meta charset="utf-8"><title>TitanGCS</title><style>
html{height:100%;-webkit-app-region:drag;user-select:none;cursor:default}
body{margin:0;padding:${ROUND}px;display:flex;flex-direction:column;align-items:center;gap:${BETWEEN}px;background:${ground};color:${text};font:600 14px/20px system-ui,sans-serif}
svg{display:block;width:84px;height:84px}
#bar{width:100%;height:4px;border-radius:2px;overflow:hidden;background:color-mix(in srgb,currentColor 18%,transparent)}
#bar i{display:block;height:100%;width:30%;border-radius:2px;background:currentColor;transition:width .15s}
#bar.busy i{animation:go 1.2s ease-in-out infinite alternate}@keyframes go{to{margin-left:70%}}
#detail:empty,[hidden]{display:none}#detail{font-size:12px;line-height:18px;font-weight:400;opacity:.75;font-variant-numeric:tabular-nums}
button{-webkit-app-region:no-drag;height:26px;padding:0 14px;border:0;border-radius:4px;background:color-mix(in srgb,currentColor 12%,transparent);color:inherit;font:inherit;font-size:12px}
button:hover{background:color-mix(in srgb,currentColor 22%,transparent)}
</style>${icon}<div id="text" role="status"></div><div id="bar" class="busy" role="progressbar"><i></i></div><div id="detail"></div><button onclick="window.close()">Skip</button><script>
function say(o){const $=(q)=>document.querySelector(q);$('#text').textContent=o.text;$('#detail').textContent=o.detail||'';$('#bar').className=o.percent<0?'busy':'';$('#bar i').style.width=o.percent<0?'':o.percent+'%';$('button').hidden=!o.skip;return document.body.offsetHeight}
</script>`

export function openSplash(colors: { ground: string; text: string }): Splash & { close(): void } {
  const skipped = new AbortController()
  const win = new BrowserWindow({
    width: WIDE, height: HIGH, frame: false, resizable: false, maximizable: false, fullscreenable: false, center: true, show: false, title: 'TitanGCS', backgroundColor: colors.ground,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'splash' },
  })
  if (!underTest) win.once('ready-to-show', () => {
    win.show()
    if (process.platform !== 'win32') return
    // Windows opens it behind the others when the person has clicked elsewhere since, and it is not seen: to the front, and then as any other
    win.setAlwaysOnTop(true)
    win.setAlwaysOnTop(false)
  })
  // it stays while the new version is put in place, but not in the way of quitting, which is how that ends: a window that can't be closed holds it up
  let installing = false
  app.once('before-quit', () => { installing = false })
  win.on('close', (e) => { if (installing) e.preventDefault() })
  win.on('closed', () => skipped.abort())
  /** as high as that, its middle where it was */
  const fit = (high: number) => {
    if (win.isDestroyed()) return
    const b = win.getBounds()
    if (b.height !== high) win.setBounds({ x: b.x, y: b.y + Math.round((b.height - high) / 2), width: WIDE, height: high })
  }
  const there = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page(colors))}`)
  return {
    skipped: skipped.signal,
    say(o) {
      if (win.isDestroyed()) return
      installing = !o.skip
      there.then(() => (win.isDestroyed() ? undefined : win.webContents.executeJavaScript(`say(${JSON.stringify(o)})`).then(fit))).catch(() => undefined) // closed meanwhile
    },
    close: () => { if (!win.isDestroyed()) win.destroy() },
  }
}
