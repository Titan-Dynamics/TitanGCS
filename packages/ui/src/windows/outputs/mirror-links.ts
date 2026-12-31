/**
 * The links of the MAVLink Mirror, kept in the settings until they are stopped: the link host has them again as the app starts,
 * and each copies the vehicle's connection once there is one.
 */
import { mirrorSetup, type MirrorLink, type MirrorSetup } from '@tgcs/core/api/outputs.ts'
import { link } from '../../stores/clients.ts'
import { onSettings, readSetting, writeSetting } from '../../stores/settings.ts'

const LINKS = 'SerialOutputPass_links'
/** Those of the setting; one that makes no sense is left out. */
export function readLinks(json: string): MirrorSetup[] {
  try {
    const list: unknown = JSON.parse(json || '[]')
    return Array.isArray(list) ? list.flatMap((l) => mirrorSetup.safeParse(l).data ?? []) : []
  } catch { return [] }
}
const kept = () => readLinks(readSetting(LINKS, ''))
const keep = (list: readonly MirrorSetup[]) => { writeSetting(LINKS, list.length ? JSON.stringify(list) : null) }
const same = (a: MirrorSetup['to'], b: MirrorSetup['to']) => JSON.stringify(mirrorSetup.shape.to.parse(a)) === JSON.stringify(mirrorSetup.shape.to.parse(b))

/** Kept once it was made: what failed is said, and not tried again at each start. */
export async function addMirror(l: MirrorSetup): Promise<void> {
  await link.call('mirror.add', l)
  keep([...kept().filter((k) => !same(k.to, l.to)), l])
}
export async function stopMirror({ id, to }: MirrorLink): Promise<void> {
  keep(kept().filter((k) => !same(k.to, to)))
  await link.call('mirror.remove', { id })
}
/** Once, by the main window. */
export function followMirrors(): void {
  let sent = ''
  const send = (again: boolean) => {
    const links = kept(), now = JSON.stringify(links)
    if (now === sent && !again) return
    sent = now
    link.call('mirror.keep', { links }).catch((e: unknown) => { console.error('The MAVLink Mirror was not set up', e) })
  }
  onSettings(() => { send(false) })
  link.onAttach(() => { send(true) })
}
