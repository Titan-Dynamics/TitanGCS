/**
 * The UAV Log Viewer in the app's theme: a style sheet that the main process lays over the viewer's own (main/log-viewer.ts). The
 * viewer takes its colors from variables (its src/app/theme.css); those of its plots are written into them, and take rules.
 */
import { showError } from '../components/index.ts'
import { desktop } from '../stores/index.ts'
import { faded, rgbOf, token, useTokens } from '../theme/tokens.ts'

/** The theme's font, with its files in it: a page of another site can't load the app's. */
const fonts = new Map<string, Promise<string>>()
function fontOf(names: string): Promise<string> {
  const made = fonts.get(names) ?? readFont(names)
  fonts.set(names, made)
  return made
}
async function readFont(names: string): Promise<string> {
  const faces = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].filter((r) => r instanceof CSSFontFaceRule)
    .filter((r) => names.includes(r.style.getPropertyValue('font-family').replace(/["']/g, '')))
    .map(async ({ style }) => {
      const url = /url\(["']?([^"')]+)/.exec(style.getPropertyValue('src'))![1]!
      const file = new Uint8Array(await (await fetch(new URL(url, sheet.href ?? document.baseURI))).arrayBuffer())
      const data = btoa(Array.from(file, (b) => String.fromCharCode(b)).join(''))
      return `@font-face{font-family:${style.getPropertyValue('font-family')};font-weight:${style.getPropertyValue('font-weight')};src:url(data:font/woff2;base64,${data}) format('woff2')}`
    }))
  return (await Promise.all(faces)).join('\n')
}

function rules(light: boolean): string {
  const text = token('text.primary'), line = (alpha: number) => faded(text, alpha), panel = token('surface.panel'), window = token('surface.window')
  const accent = token('accent.color'), primary = token('button.primary'), ink = token('button.primaryText'), rgb = (n: Parameters<typeof rgbOf>[0]) => rgbOf(n).join(' ')
  const own: Record<string, string> = {
    bg: window, 'bg-a': window, 'bg-b': window, glass: faded(panel, 0.92), 'glass-strong': faded(panel, 0.97),
    line: line(0.1), 'line-2': line(0.2), fill: token('surface.control'), 'fill-hover': token('surface.strong'), well: token('surface.control'),
    'plot-pane': panel, text, muted: token('text.secondary'), dim: token('text.tertiary'),
    accent, 'accent-rgb': rgb('accent.color'), 'accent-2': accent, 'accent-3': accent, 'accent-dark': accent, 'accent-ink': ink,
    danger: token('status.warning'), 'danger-rgb': rgb('status.warning'),
    btn: primary, 'btn-hover': `color-mix(in srgb,${primary},${ink} 12%)`, 'btn-active': `color-mix(in srgb,${primary},${ink} 20%)`, banner: accent,
    scroll: token('surface.strong'), radius: token('radius.panel'), 'radius-ctl': token('radius.field'), font: token('font.body'), mono: token('font.mono'),
  }
  const at = (list: string, look: string) => `${list}{${look.replaceAll(';', '!important;')}!important}`
  return [
    `:root:root{${Object.entries(own).map(([name, value]) => `--${name}:${value}`).join(';')};--bs-emphasis-color:${text};--bs-link-color-rgb:${rgbOf('text.primary').join(',')};--bs-link-hover-color-rgb:${rgbOf('text.primary').join(',')};color-scheme:${light ? 'light' : 'dark'}}`,
    at('.ui-btn,.ui-input,.ui-select', 'border-radius:var(--radius-ctl)'),
    at('.tabholder', 'background:var(--bg)'),
    // a picture in white
    light ? at('img.logo', 'filter:brightness(0)') : '',
    // the plots
    at('.js-plotly-plot text', 'font-family:var(--font)'),
    at('.js-plotly-plot :is(.bglayer .bg,.rangeslider-bg)', `fill:${token('surface.chart')}`),
    at('.js-plotly-plot :is(.xgrid,.ygrid)', `stroke:${line(0.08)}`),
    at('.js-plotly-plot .zl', `stroke:${line(0.18)}`),
    at('.js-plotly-plot :is(.xtick text,.xtitle)', 'fill:var(--muted)'),
    at('.js-plotly-plot .legend .bg', 'fill:var(--fill);stroke:var(--line)'),
    at('.js-plotly-plot :is(.legendtext,.updatemenu-item-text)', 'fill:var(--text)'),
    at('.js-plotly-plot .updatemenu-item-rect', 'fill:var(--fill);stroke:var(--line)'),
    at('.js-plotly-plot .hoverlayer :is(.hovertext,.axistext)>path', 'fill:var(--fill);stroke:var(--line-2)'),
    at('.js-plotly-plot .hoverlayer text', 'fill:var(--text)'),
    at('.js-plotly-plot .modebar-btn path', 'fill:var(--muted)'),
    at('.js-plotly-plot .modebar-btn:is(.active,:hover) path', 'fill:var(--accent)'),
    // the clock and the timeline
    at('.cesium-animation-themeDisabled,.cesium-animation-themeKnob', 'color:var(--plot-pane)'),
    at('.cesium-animation-shuttleRingBack', 'fill:var(--plot-pane);stroke:var(--line)'),
    at('.cesium-animation-knobOuter,.cesium-animation-rectButton:not(:hover,.cesium-animation-buttonToggled) .cesium-animation-buttonMain', 'stroke:var(--line-2)'),
    at('.cesium-viewer-toolbar .cesium-toolbar-button:is(:hover,:active)', 'color:var(--text)'),
    ...([['Main', 0.45], ['Sub', 0.28], ['Tiny', 0.16]] as const).map(([tic, alpha]) => at(`.cesium-timeline-tic${tic}`, `background:${line(alpha)}`)),
  ].join('\n')
}
const show = async (path?: string): Promise<void> => {
  const css = `${await fontOf(token('font.body'))}\n${rules(document.documentElement.dataset['theme'] === 'light')}`
  await desktop.call('window.logViewer', { css, ...(path !== undefined && { path }) })
}

let following = false
/** Opens a log in it. It then has the app's theme for as long as it is open. */
export function showViewer(path: string): void {
  show(path).catch((e: unknown) => showError('View Log', e))
  if (following) return
  following = true
  useTokens.subscribe(() => void show().catch(console.error))
}
