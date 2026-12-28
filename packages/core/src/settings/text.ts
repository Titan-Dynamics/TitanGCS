/** A setting as code has it; the settings keep each one as text. */
export type SettingValue = string | number | boolean
/** The type a fallback stands for: `parseSetting(text, 0)` is a number, not the type 0. */
export type Wide<T> = T extends boolean ? boolean : T extends number ? number : T extends string ? string : never

/**
 * A setting's text as the fallback's type: a boolean is "true" or "false" in any case, with spaces around it; a number is
 * finite. The fallback where the text is not one, or there is none.
 */
export function parseSetting<T extends SettingValue>(text: string | undefined, fallback: T): Wide<T> {
  const same = fallback as unknown as Wide<T>
  if (text === undefined) return same
  if (typeof fallback === 'boolean') {
    const t = text.trim().toLowerCase()
    return (t === 'true' ? true : t === 'false' ? false : fallback) as Wide<T>
  }
  if (typeof fallback === 'number') return (text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : fallback) as Wide<T>
  return text as Wide<T>
}

/** The text a setting is kept as: booleans "True" and "False", numbers as `String` writes them. */
export const formatSetting = (v: SettingValue): string => (typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v))
