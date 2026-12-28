import type { SerialPortInfo } from '@tgcs/core/api/link.ts'
export { isFlightController } from '@tgcs/core/link/auto-list.ts'
/** A serial port over Bluetooth: Windows' "Standard Serial over Bluetooth link", macOS's Bluetooth-… ports, Linux's rfcomm. */
export const isBluetooth = (port: { path: string; description: string }): boolean => /bluetooth|rfcomm/i.test(`${port.path} ${port.description}`)

/** "18.42KB/s", "612B/s" */
export const rate = (bytes: number): string => (bytes >= 1024 ? `${(bytes / 1024).toFixed(2)}KB/s` : `${Math.round(bytes)}B/s`)
/** A link's quality bars: the first is lit above 20 percent, the second above 50, the third above 80 (LinkBars, the HUD's). */
export const LINK_STEPS = [20, 50, 80] as const
/** How a link's quality is: 0 good from 80 percent, 1 a caution from 50, 2 bad under that. The HUD's alert levels. */
export const linkLevel = (percent: number): 0 | 1 | 2 => (percent >= LINK_STEPS[2] ? 0 : percent >= LINK_STEPS[1] ? 1 : 2)
/** The color of a link's quality, by its level. */
export const qualityTone = (percent: number): 'gn' | 'yl' | 'rd' => (['gn', 'yl', 'rd'] as const)[linkLevel(percent)]

/** "host:5760", "[::1]:5760", or a host alone with the port TP would use. Undefined when it is neither. */
export function parseEndpoint(text: string, port: number): { host: string; port: number } | undefined {
  const t = text.trim()
  const [, six, name, number] = /^(?:\[([0-9a-f:.]+)\]|([^\s:/[\]]+))(?::(\d{1,5}))?$/i.exec(t) ?? []
  const host = six ?? name
  const p = number === undefined ? port : Number(number)
  return host !== undefined && p >= 1 && p <= 65535 ? { host, port: p } : undefined
}
export const formatEndpoint = (host: string, port: number): string => `${host.includes(':') ? `[${host}]` : host}:${port}`

/** Its friendly name without the port in brackets, which is shown under it. */
export function portName({ path, description }: SerialPortInfo): string {
  const name = description.replace(`(${path})`, '').trim()
  // some systems describe a port by its path
  return name && name !== path ? name : path.replace(/^\/dev\/(cu\.|tty\.)?/, '')
}
/** Controls/ConnectionControl.resx, cmb_Baud.Items */
export const bauds = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 111100, 115200, 230400, 460800, 500000, 625000, 921600, 1000000, 1500000]
