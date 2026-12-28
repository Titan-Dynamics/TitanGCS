import { crc32 as zlibCrc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { crc16Ccitt, crc32, crc32Small } from '../../src/util/crc.ts'

const check = new TextEncoder().encode('123456789')
const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 37 + (i >> 3)) & 0xff)

describe('CRC-32', () => {
  it('gives the check values', () => {
    expect(crc32(check)).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
    expect(crc32Small(new Uint8Array())).toBe(0)
  })
  it('is what node:zlib gives, and carries on from an earlier result', () => {
    expect(crc32(bytes)).toBe(zlibCrc32(bytes))
    expect(crc32(bytes.subarray(400), crc32(bytes.subarray(0, 400)))).toBe(crc32(bytes))
    expect(crc32(bytes, 0x12345678)).toBe(zlibCrc32(bytes, 0x12345678))
  })
  it('without inversion, carries on from an earlier state', () => {
    expect(crc32Small(bytes)).toBe((~crc32(bytes, 0xffffffff)) >>> 0)
    expect(crc32Small(bytes.subarray(10), crc32Small(bytes.subarray(0, 10)))).toBe(crc32Small(bytes))
  })
})

describe('CRC-16 CCITT', () => {
  // bit by bit, as the copies it replaces were written
  const slow = (data: Iterable<number>, crc: number) => {
    for (const b of data) {
      crc ^= b << 8
      for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
    }
    return crc
  }
  it('gives XMODEM from 0 and CCITT-FALSE from 0xFFFF', () => {
    expect(crc16Ccitt(check)).toBe(0x31c3)
    expect(crc16Ccitt(check, 0xffff)).toBe(0x29b1)
    expect(crc16Ccitt([])).toBe(0)
  })
  it('is the bit by bit one, from any start, and carries on', () => {
    for (const start of [0, 0xffff, 0x1d0f, 0x8000]) expect(crc16Ccitt(bytes, start)).toBe(slow(bytes, start))
    expect(crc16Ccitt([...bytes.subarray(500)], crc16Ccitt(bytes.subarray(0, 500), 0xffff))).toBe(crc16Ccitt(bytes, 0xffff))
  })
})
