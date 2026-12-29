/** A plugin's own screen: in the list of screens, and what it shows. Controls as a tab has them, or a page of the plugin's in a frame. */
import './plugins.css'
import { useEffect, useMemo, type ReactNode } from 'react'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { EmptyState } from '../components/index.ts'
import { navigate, usePage } from '../shell/navigation.ts'
import { Icon, iconNames, type IconName } from '../theme/Icon.tsx'
import { css } from '../theme/tokens.ts'
import { PageView } from './PageView.tsx'
import { PanelView } from './parts.tsx'
import { added, useAdded, type Contribution } from './store.ts'

interface HeldScreen { title: string; icon?: string; onEvent: Callback }
export interface PluginScreenInfo { id: string; title: string; icon: string | undefined; open(): void }
const idOf = (c: Contribution): string => `${c.plugin}:${c.key}`
const infoOf = (c: Contribution): PluginScreenInfo => {
  const { title, icon } = c.value as HeldScreen
  return { id: idOf(c), title: String(title), icon: typeof icon === 'string' ? icon : undefined, open: () => navigate('plugin', idOf(c)) }
}
/** The screens the plugins added, in the order they did. */
export const pluginScreens = (): PluginScreenInfo[] => added('screen').map(infoOf)
export function usePluginScreens(): PluginScreenInfo[] {
  const list = useAdded('screen')
  return useMemo(() => list.map(infoOf), [list])
}
/** The one in sight, if the plugin's screen is. */
export const usePluginPage = (): string => usePage('plugin', '')[0]

const PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s,.+eE-]+$/
/** One of the app's by its name, or a path on 24 x 24 in the text's color; a plug for one that is neither. */
export function PluginIcon({ shape, size = 20 }: { shape: string | undefined; size?: number }): ReactNode {
  if (shape !== undefined && (iconNames as string[]).includes(shape)) return <Icon name={shape as IconName} size={size} />
  if (shape === undefined || shape.length > 2000 || !PATH.test(shape)) return <Icon name="tools" size={size} />
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', strokeWidth: css('icon.stroke') }} focusable="false" aria-hidden>
      <path d={shape} />
    </svg>
  )
}

/** The screen `plugin` of the shell: whichever of the plugins' screens was chosen. */
export default function PluginScreen() {
  const page = usePluginPage()
  const c = useAdded('screen').find((s) => idOf(s) === page)
  const html = useAdded('html').find((h) => h.plugin === c?.plugin && h.key === `screen:${c.key}`)
  // its plugin was turned off, or ended
  useEffect(() => { if (!c) navigate('fly') }, [c])
  if (!c) return <EmptyState icon="tools" title="This plugin is not running" />
  if (html) return <PageView key={page} c={c} page={html.value as { html: string; css: string }} />
  return <div className="pl-screen col"><h1 className="h2">{(c.value as HeldScreen).title}</h1><div className="grow pl-screen-body"><PanelView plugin={c.plugin} id={`screen:${c.key}`} /></div></div>
}
