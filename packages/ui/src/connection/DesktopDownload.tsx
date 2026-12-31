/** In a browser on a computer: the desktop app's newest development build, for this system. */
import { useEffect, useState } from 'react'
import { named } from '../analytics/events.ts'
import { track } from '../analytics/track.ts'
import { can } from '../stores/browser.ts'

const repository = 'Titan-Dynamics/TitanGCS', tag = 'development-build'
export const releasePage = `https://github.com/${repository}/releases/tag/${tag}`
export type System = 'macOS' | 'Windows' | 'Linux'
/** The end of the installer's name, artifactName in apps/desktop/electron-builder.yml. There is none for a Mac with an Intel processor. */
const ending = (system: System, processor: string | undefined): string | undefined => (system === 'Windows' ? '-win-x64-setup.exe'
  : system === 'Linux' ? `-linux-${processor === 'arm' ? 'arm64' : 'x86_64'}.AppImage` : processor === 'x86' ? undefined : '-mac-arm64.dmg')

/** The computer's system; undefined on a phone or tablet, and an iPad says that it is a Mac. */
export function systemOf(agent: string, touchPoints: number): System | undefined {
  if (/Android|iPhone|iPad|CrOS/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return undefined
  return /Macintosh/.test(agent) ? 'macOS' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : undefined
}
export interface Asset { name: string; browser_download_url: string }
export function installerOf(assets: readonly Asset[], system: System, processor?: string): string | undefined {
  const end = ending(system, processor)
  return end && assets.find((a) => a.name.endsWith(end))?.browser_download_url
}

/** Asked once; again only after it failed. */
let asked: Promise<readonly Asset[]> | undefined
const assets = () => (asked ??= fetch(`https://api.github.com/repos/${repository}/releases/tags/${tag}`).then(async (r) => {
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
  return ((await r.json()) as { assets: Asset[] }).assets
}).catch((e: unknown) => {
  asked = undefined
  throw e
}))
/** "arm" or "x86". Only Chrome and Edge say it. */
async function processorOf(): Promise<string | undefined> {
  const { userAgentData } = navigator as { userAgentData?: { getHighEntropyValues(of: string[]): Promise<{ architecture?: string }> } }
  return (await userAgentData?.getHighEntropyValues(['architecture']))?.architecture
}

/** Whether the desktop app can be offered: in a browser, on a computer. */
export const offersDesktop = (): boolean => can.askPorts && systemOf(navigator.userAgent, navigator.maxTouchPoints) !== undefined

/** The installer for this system, or the page with them all until it is known and where there is none. */
export function useDesktopDownload(): { system: System | undefined; href: string; label: string } {
  const [system] = useState(() => systemOf(navigator.userAgent, navigator.maxTouchPoints))
  const [installer, setInstaller] = useState<string>()
  useEffect(() => {
    if (!system) return
    let here = true
    // without an answer the link stays the release's page, which has them all
    void Promise.all([assets(), processorOf()]).then(([list, processor]) => { if (here) setInstaller(installerOf(list, system, processor)) }).catch((e: unknown) => console.warn('The desktop app’s installer was not found', e))
    return () => { here = false }
  }, [system])
  return { system, href: installer ?? releasePage, label: installer ? `Download for ${system}` : 'Download the desktop app' }
}

/** Where it was pressed, for the statistics. */
export type DownloadPlace = 'welcome' | 'connection' | 'video' | 'help' | 'help_all'
export const countDownload = (from: DownloadPlace, system: System | undefined): void => track(named('download', from, 'clicked'), { from, system })

export function DesktopDownload({ from }: { from: DownloadPlace }) {
  const { system, href, label } = useDesktopDownload()
  if (!system) return null
  return <a className="lk s12" href={href} target="_blank" rel="noopener noreferrer" onClick={() => countDownload(from, system)}>{label}</a>
}
