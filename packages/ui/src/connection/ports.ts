import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
import { link } from '../stores/clients.ts'
import { usePoll } from '../stores/follow.ts'

/** The serial ports, or why there are none: the system could not list them. */
export interface PortList { ports: SerialPortInfo[]; error: string | undefined }
const NONE: PortList = { ports: [], error: undefined }
/** How often the list is asked for while it is shown, so that it follows plugging and unplugging. */
export const PORTS_EVERY = 2000

export const askPorts = (): Promise<PortList> =>
  link.call('ports.list', {}).then((ports) => ({ ports, error: undefined }), (e: unknown) => ({ ports: [], error: e instanceof Error ? e.message : String(e) }))
/** Whether two lists say the same: then the one shown is kept. */
export const samePorts = (a: PortList, b: PortList): boolean => JSON.stringify(a) === JSON.stringify(b)
/** The serial ports while the component is there, asked for every 2 s after the last answer. In the order the host gives them. */
export const useSerialPorts = (): PortList => usePoll(askPorts, PORTS_EVERY, NONE, [], samePorts)
