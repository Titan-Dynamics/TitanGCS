/** Sends a file by XMODEM with CRC and blocks of 128 bytes. TP Radio/XModem.cs. */
import type { BytePort } from '../sik/port.ts'
import { crc16Ccitt } from '../util/crc.ts'

export const SOH = 0x01
export const EOT = 0x04
export const ACK = 0x06
export const NAK = 0x15
export const CAN = 0x18
const C = 0x43
const SIZE = 128
/** what the last block is filled up with */
const FILL = 0x26
const TRIES = 10
const TIMEOUT = 2000

export function xmodemBlock(number: number, data: Uint8Array): Uint8Array {
  const packet = new Uint8Array(SIZE + 5).fill(FILL)
  packet.set([SOH, number & 0xff, 255 - (number & 0xff)])
  packet.set(data, 3)
  // CRC-16/XMODEM: polynomial 0x1021 from 0
  const crc = crc16Ccitt(packet.subarray(3, 3 + SIZE))
  packet.set([crc >> 8, crc & 0xff], 3 + SIZE)
  return packet
}

/** Sends one packet until it is acknowledged. A receiver that is still asking to start ('C') is let finish. */
async function deliver(port: BytePort, packet: Uint8Array, what: string): Promise<void> {
  let cancels = 0
  for (let n = 0; n < TRIES; n++) {
    port.discard()
    await port.write(packet)
    const until = performance.now() + TIMEOUT
    for (;;) {
      const b = await port.read(until - performance.now())
      if (b === ACK) return
      // two in a row: one alone can be noise
      if (b === CAN && ++cancels >= 2) throw new Error('The radio stopped taking the firmware.')
      if (b !== CAN) cancels = 0
      if (b === undefined || b === NAK) break
      if (b !== C && b !== CAN) break
    }
  }
  throw new Error(`The radio didn't take ${what} of the firmware, after ${TRIES} tries.`)
}
/** The receiver has asked to start. `progress` is 0 to 1. */
export async function xmodemSend(port: BytePort, data: Uint8Array, progress: (done: number) => void = () => {}): Promise<void> {
  const blocks = Math.ceil(data.length / SIZE)
  for (let i = 0; i < blocks; i++) {
    await deliver(port, xmodemBlock(i + 1, data.subarray(i * SIZE, (i + 1) * SIZE)), `part ${i + 1} of ${blocks}`)
    progress((i + 1) / blocks)
  }
  await deliver(port, Uint8Array.of(EOT), 'the end')
}
