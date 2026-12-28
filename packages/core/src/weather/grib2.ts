/**
 * GRIB2, the format of the weather models' files (WMO Manual on Codes 306, FM 92; NCEP's
 * https://www.nco.ncep.noaa.gov/pmb/docs/grib2/grib2_doc/), as far as NOAA's GFS uses it: a grid of latitude and longitude
 * (template 3.0) from the north west, packed simply (5.0) or in groups of differences (5.2 and 5.3), with no value missing.
 */
export interface GribField { width: number; height: number; north: number; west: number; step: number; values: Float32Array }

/** its negative numbers have a sign and not a complement */
const signed = (v: DataView, at: number, bytes: 1 | 2 | 4) => {
  const n = bytes === 1 ? v.getUint8(at) : bytes === 2 ? v.getUint16(at) : v.getUint32(at), top = 2 ** (bytes * 8 - 1)
  return n >= top ? top - n : n
}

/** the numbers of `bits` each from a place on; from one run to the next it goes on at a whole byte */
class Bits {
  #at: number
  #bit = 0
  readonly #bytes: Uint8Array
  constructor(bytes: Uint8Array, at: number) { this.#bytes = bytes; this.#at = at }
  next(bits: number): number {
    let n = 0
    while (bits > 0) {
      const have = 8 - this.#bit, take = Math.min(have, bits)
      n = n * 2 ** take + ((this.#bytes[this.#at]! >> (have - take)) & ((1 << take) - 1))
      bits -= take
      if ((this.#bit += take) === 8) { this.#bit = 0; this.#at++ }
    }
    return n
  }
  whole(): void { if (this.#bit) { this.#bit = 0; this.#at++ } }
  run(count: number, bits: number): Float64Array {
    const out = new Float64Array(count)
    for (let i = 0; i < count; i++) out[i] = this.next(bits)
    this.whole()
    return out
  }
}

function unpack(bytes: Uint8Array, v: DataView, five: number, seven: number, count: number): Float32Array {
  const template = v.getUint16(five + 9), reference = v.getFloat32(five + 11), two = 2 ** signed(v, five + 15, 2), ten = 10 ** -signed(v, five + 17, 2), width = v.getUint8(five + 19)
  if (v.getUint32(five + 5) !== count) throw new RangeError('GRIB2: values are missing')
  const out = new Float32Array(count), bits = new Bits(bytes, seven + 5)
  if (template === 0) {
    for (let i = 0; i < count; i++) out[i] = (reference + bits.next(width) * two) * ten
    return out
  }
  if ((template !== 2 && template !== 3) || v.getUint8(five + 22)) throw new RangeError(`GRIB2: packing ${template} isn't read`)
  const order = template === 3 ? v.getUint8(five + 47) : 0, octets = template === 3 ? v.getUint8(five + 48) : 0
  if (order > 2) throw new RangeError(`GRIB2: differences of order ${order}`)
  // the first values as they are, and the least of the differences
  const extra = Array.from({ length: order && order + 1 }, () => {
    const n = bits.next(octets * 8), top = 2 ** (octets * 8 - 1)
    return n >= top ? top - n : n
  })
  const groups = v.getUint32(five + 31), least = extra[order] ?? 0
  const references = bits.run(groups, width)
  const widths = bits.run(groups, v.getUint8(five + 36)), lengths = bits.run(groups, v.getUint8(five + 46))
  const narrowest = v.getUint8(five + 35), shortest = v.getUint32(five + 37), more = v.getUint8(five + 41)
  let at = 0, before = 0, last = 0
  for (let g = 0; g < groups; g++) {
    const wide = narrowest + widths[g]!, length = g === groups - 1 ? v.getUint32(five + 42) : shortest + lengths[g]! * more
    if (at + length > count) throw new RangeError('GRIB2: more values than places')
    for (let i = 0; i < length; i++, at++) {
      let n = references[g]! + (wide && bits.next(wide))
      if (at < order) n = extra[at]!
      else if (order === 1) n += least + last
      else if (order === 2) n += least + 2 * last - before
      before = last
      last = n
      out[at] = (reference + n * two) * ten
    }
  }
  if (at !== count) throw new RangeError('GRIB2: fewer values than places')
  return out
}

/** The fields of the messages in a piece of a file. */
export function readGrib2(bytes: Uint8Array): GribField[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), fields: GribField[] = []
  for (let start = 0; start + 16 <= bytes.length;) {
    if (v.getUint32(start) !== 0x47524942 || v.getUint8(start + 7) !== 2) throw new RangeError('GRIB2: not a message')
    const end = start + v.getUint32(start + 8) * 2 ** 32 + v.getUint32(start + 12)
    if (end > bytes.length || end <= start) throw new RangeError('GRIB2: cut off')
    let grid: Omit<GribField, 'values'> | undefined, five = 0
    for (let at = start + 16; at < end - 4;) {
      const length = v.getUint32(at), section = v.getUint8(at + 4)
      if (length < 5) throw new RangeError('GRIB2: a section without a length')
      if (section === 3) {
        const step = v.getUint32(at + 63) / 1e6
        if (v.getUint16(at + 12) !== 0 || v.getUint8(at + 71) !== 0 || v.getUint32(at + 67) / 1e6 !== step) throw new RangeError("GRIB2: this grid isn't read")
        grid = { width: v.getUint32(at + 30), height: v.getUint32(at + 34), north: signed(v, at + 46, 4) / 1e6, west: signed(v, at + 50, 4) / 1e6, step }
      } else if (section === 5) five = at
      else if (section === 6 && v.getUint8(at + 5) !== 255) throw new RangeError('GRIB2: values are missing')
      else if (section === 7) {
        if (!grid || !five) throw new RangeError('GRIB2: values without a grid')
        fields.push({ ...grid, values: unpack(bytes, v, five, at, grid.width * grid.height) })
      }
      at += length
    }
    start = end
  }
  return fields
}
