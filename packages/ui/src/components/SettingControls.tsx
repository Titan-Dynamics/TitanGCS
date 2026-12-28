/** The controls of an app setting, each kept in the settings as it is changed, as params/controls.tsx are of a parameter. */
import type { ReactNode } from 'react'
import { useSetting } from '../stores/settings.ts'
import { Checkbox } from './Checkbox.tsx'
import { Field } from './Field.tsx'
import { NumberField } from './NumberField.tsx'
import { KeyValue } from './Row.tsx'
import { Select, type Option } from './Select.tsx'

/** What every setting's row has: its name, which also names its control, and KeyValue's hint, tip and indent. */
interface SettingRow {
  name: string
  /** the setting's key */
  setting: string
  hint?: ReactNode
  tip?: string | undefined
  indent?: boolean | undefined
  disabled?: boolean | undefined
  /** the control is on a card's ground */
  onCard?: boolean | undefined
  /** of the control, in px */
  width?: number | undefined
}
const rowOf = ({ name, hint, tip, indent }: SettingRow) => ({ name, ...(hint !== undefined && { hint }), tip, indent })

/** A tick for a setting that is on or off; `first`, off unless said, is what it is until it is changed. */
export function SettingCheck({ setting, first = false, tip, disabled, children }: { setting: string; first?: boolean; tip?: string | undefined; disabled?: boolean | undefined; children: ReactNode }) {
  const [on, set] = useSetting(setting, first)
  return <Checkbox checked={on} onChange={set} disabled={disabled} {...(tip !== undefined && { tip })}>{children}</Checkbox>
}
/** One of a list, in a row with its name. A value kept that is not in `options` shows as `first`. 170 px unless said. */
export function SettingSelect<T extends string | number>({ options, first, ...row }: SettingRow & { first: T; options: readonly Option<T>[] }) {
  const [saved, set] = useSetting<string | number>(row.setting, first)
  const value = options.find((o) => o.value === saved)?.value ?? first
  return (
    <KeyValue {...rowOf(row)}>
      <Select label={row.name} value={value} options={options} onChange={(v: T) => set(v)} width={row.width ?? 170} disabled={row.disabled ?? false} {...(row.onCard && { onCard: true })} />
    </KeyValue>
  )
}
/** A number, in a row with its name. 120 px unless said. */
export function SettingNumber({ first, unit, min, max, step, decimals, steppers, ...row }: SettingRow & { first: number; unit?: ReactNode; min?: number; max?: number; step?: number; decimals?: number; steppers?: boolean }) {
  const [value, set] = useSetting(row.setting, first)
  return (
    <KeyValue {...rowOf(row)}>
      <NumberField aria-label={row.name} value={value} onChange={set} width={row.width ?? 120} disabled={row.disabled ?? false}
        {...(unit !== undefined && { unit })} {...(min !== undefined && { min })} {...(max !== undefined && { max })} {...(step !== undefined && { step })}
        {...(decimals !== undefined && { decimals })} {...(steppers && { steppers })} {...(row.onCard && { onCard: true })} />
    </KeyValue>
  )
}
/** A line of text, in a row with its name. 230 px unless said; `max` letters at most. */
export function SettingText({ first = '', max, placeholder, ...row }: SettingRow & { first?: string; max?: number; placeholder?: string }) {
  const [value, set] = useSetting(row.setting, first)
  return (
    <KeyValue {...rowOf(row)}>
      <Field aria-label={row.name} value={value} onChange={set} width={row.width ?? 230} disabled={row.disabled ?? false}
        {...(max !== undefined && { maxLength: max })} {...(placeholder !== undefined && { placeholder })} {...(row.onCard && { onCard: true })} />
    </KeyValue>
  )
}
