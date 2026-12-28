/** MAVLink enum values by their names, and names as words. */

type Enum = Readonly<Record<string, number>>
const reverse = new WeakMap<Enum, ReadonlyMap<number, string>>()

/** A value's name in a generated enum ('TEMPORARILY_REJECTED', 'QUADROTOR'); undefined for one it doesn't have. */
export function enumName(e: Enum, value: number): string | undefined {
  let names = reverse.get(e)
  if (!names) {
    // no enum gives one value two names, so the first is the only one
    const map = new Map<number, string>()
    for (const [name, v] of Object.entries(e)) if (!map.has(v)) map.set(v, name)
    reverse.set(e, (names = map))
  }
  return names.get(value)
}
/** The names of the bits that are set, in the enum's order. */
export function enumFlags(e: Enum, bits: number | bigint): string[] {
  const set = typeof bits === 'bigint' ? bits : Number.isFinite(bits) ? BigInt(Math.trunc(bits)) : 0n
  return Object.entries(e).filter(([, bit]) => (set & BigInt(bit)) !== 0n).map(([name]) => name)
}

export interface EnumWordsOptions {
  /** 'title' (the default): 'Fixed Wing'; 'sentence': 'Fixed wing'; 'lower': 'fixed wing' */
  case?: 'title' | 'sentence' | 'lower'
  /** words that stay as they are written: VTOL, GPS */
  keep?: ReadonlySet<string>
  /** a word with a digit in it stays as it is written: 2D, MK2 */
  digits?: boolean
}
/** An enum name as words: 'FIXED_WING' to 'Fixed Wing'. The leading '_' of '_3D_FIX' goes. */
export function enumWords(name: string, o: EnumWordsOptions = {}): string {
  const kept = (w: string) => o.keep?.has(w) === true || (o.digits === true && /\d/.test(w))
  const capital = (w: string) => w.slice(0, 1).toUpperCase() + w.slice(1).toLowerCase()
  const style = o.case ?? 'title'
  return name.split('_').filter(Boolean)
    .map((w, i) => (kept(w) ? w : style === 'title' || (style === 'sentence' && i === 0) ? capital(w) : w.toLowerCase()))
    .join(' ')
}
