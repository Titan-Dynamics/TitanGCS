/** CRC-32 and CRC-16 CCITT. MAVLink's own CRC, X.25, is reflected and is in mavlink/crc.ts. */

/** The CRC-32 table: IEEE 802.3, reflected. */
const TABLE32 = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

/**
 * CRC-32 that isn't inverted at the start or the end: crc32_small of the PX4 and ArduPilot bootloaders, crc_crc32
 * of MAVFTP. `state` carries on from an earlier call.
 */
export function crc32Small(data: Uint8Array, state = 0): number {
  let c = state
  for (const b of data) c = TABLE32[(c ^ b) & 0xff]! ^ (c >>> 8)
  return c >>> 0
}
/** The usual CRC-32, of zip, xz and Ethernet. `start` carries on from an earlier result, as node:zlib's crc32 does. */
export const crc32 = (data: Uint8Array, start = 0): number => ~crc32Small(data, ~start >>> 0) >>> 0

/** The CRC-16 table of the polynomial 0x1021, not reflected. */
const TABLE16 = Uint16Array.from({ length: 256 }, (_, i) => {
  let c = i << 8
  for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1
  return c & 0xffff
})
/**
 * CRC-16 of the polynomial 0x1021, most significant bit first, with no XOR at the end. `crc` is where it starts:
 * 0 gives CRC-16/XMODEM (ArduPilot's crc16_ccitt), 0xFFFF CRC-16/CCITT-FALSE (DroneCAN's). It also carries on from an
 * earlier result.
 */
export function crc16Ccitt(data: Iterable<number>, crc = 0): number {
  for (const b of data) crc = ((crc << 8) ^ TABLE16[((crc >> 8) ^ b) & 0xff]!) & 0xffff
  return crc
}
