/** Parameters that are tried out here: nothing is written to a vehicle. */
import { useState } from 'react'
import { isBitSet, optionOf, toggleBit, type ParamChoices } from '@tgcs/core/params/choices.ts'
import { choicesOf, numberStep } from '@tgcs/core/params/metadata.ts'
import { MAV_PARAM_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'
import { Button, Checkbox, KeyValue, NumberField, Popover, Select } from '../../components/index.ts'
import { useMeta } from '../../params/index.ts'

const WIDTH = 150
/** One of them by its name, with what its documentation calls for: a list, ticks or a number. */
export function LocalParam({ name, like, value, changed, onChange }: { name: string; /** one with the same documentation, where it has none */ like?: string | undefined; value: number; changed?: boolean | undefined; onChange: (value: number) => void }) {
  const of = useMeta(), meta = of(name) ?? (like ? of(like) : undefined), choices = choicesOf(meta), s = numberStep(meta)
  const options = choices?.areBits === false ? choices.all.map((c) => ({ value: c.value, label: c.name })) : undefined
  return (
    <KeyValue name={<span className={changed ? 'b cy' : undefined}>{name}</span>} tip={meta?.description}>
      {choices?.areBits ? <Bits name={name} value={value} choices={choices} onChange={onChange} />
        : options ? <Select small label={name} width={WIDTH} value={optionOf(options, value)} onChange={onChange} options={options.some((o) => o.value === optionOf(options, value)) ? options : [...options, { value, label: `${value}` }]} />
        : <NumberField small aria-label={name} width={WIDTH} value={value} unit={meta?.units} step={s?.increment ?? 1} outOfRange="mark" {...(s && { min: s.min, max: s.max })} onChange={onChange} />}
    </KeyValue>
  )
}
function Bits({ name, value, choices, onChange }: { name: string; value: number; choices: ParamChoices; onChange: (value: number) => void }) {
  const [at, setAt] = useState<Element>()
  const on = choices.all.filter((c) => isBitSet(value, c.value))
  return (
    <>
      <Button size="small" style={{ width: WIDTH }} aria-label={name} aria-haspopup="dialog" aria-expanded={at !== undefined} onClick={(e) => setAt(at ? undefined : e.currentTarget)}>
        <span className="el">{on.length ? on.map((c) => c.name).join(', ') : 'None'}</span>
      </Button>
      {at && (
        <Popover anchor={at} onClose={() => setAt(undefined)} role="dialog" label={`${name} bits`} className="menu" style={{ padding: 12, maxHeight: 420 }}>
          <div className="col g4" role="group" aria-label={`${name} bits`}>
            {choices.all.map((c) => <Checkbox key={c.value} checked={isBitSet(value, c.value)} onChange={() => onChange(toggleBit(value, c.value, MAV_PARAM_TYPE.INT32))}>{c.name}</Checkbox>)}
          </div>
        </Popover>
      )}
    </>
  )
}
