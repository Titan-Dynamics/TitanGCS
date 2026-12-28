import { useState } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { enumName } from '@tgcs/core/mavlink/names.ts'
import { Button, EmptyState, Field, IconButton, prompt, showMessage, Table, Tr } from '../../components/index.ts'
import { readSetting, writeSetting } from '../../stores/index.ts'
import { closeWindow } from '../WindowHost.tsx'
import { newCommand, readCommands, writeCommands, type ExtraCommand } from './mission-commands.ts'

/** Commands the PLAN screen offers beside its own, and what their parameters are called there. TP Controls/MavCommandSelection.cs. */
export default function MissionCommands() {
  const [list, setList] = useState<ExtraCommand[]>(() => readCommands(readSetting('PlannerExtraCommand', ''), readSetting('PlannerExtraCommandIDs', '')))
  const add = async () => {
    const isId = (t: string) => /^\d+$/.test(t) && Number(t) <= 65535
    const text = await prompt({ title: 'Add a Command', label: "The command's ID, such as 183", action: 'Add', check: (t) => (isId(t) ? undefined : "A command's ID is a number from 0 to 65535.") })
    if (text === null) return
    const id = Number(text)
    const there = list.find((c) => c.id === id)
    if (there) return showMessage('Add a Command', `${there.name} is in the list already.`)
    const name = enumName(MAV_CMD, id) ?? (await prompt({ title: 'Add a Command', label: 'MAVLink has none of this ID. What is it called?', value: 'NEW_COMMAND', action: 'Add', check: (t) => (t.trim() === '' ? 'It needs a name.' : list.some((c) => c.name === t.trim()) ? `${t.trim()} is in the list already.` : undefined) }))?.trim()
    if (name) setList((l) => [...l, newCommand(id, name)])
  }
  const save = () => {
    const { commands, ids } = writeCommands(list)
    writeSetting('PlannerExtraCommand', commands)
    writeSetting('PlannerExtraCommandIDs', ids)
    closeWindow('mission-commands')
  }
  return (
    <div className="col g12">
      <p className="s12 t2">The PLAN screen offers these beside its own commands. A parameter with no name can't be edited there.</p>
      {list.length === 0 ? <EmptyState title="None added yet" /> : (
        <Table label="Mission Command List" columns="44px minmax(120px,1fr) repeat(7, 78px) 28px" least={870} sticky style={{ maxHeight: 420 }}
          heads={['ID', 'Command', 'Param 1', 'Param 2', 'Param 3', 'Param 4', 'Param 5', 'Param 6', 'Param 7', '']}>
          {list.map((c) => (
            <Tr key={c.id} cells={[
              <span className="n">{c.id}</span>,
              <span className="b" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{c.name}</span>,
              ...c.params.map((p, i) => <Field key={i} small width={78} aria-label={`${c.name} param ${i + 1}`} value={p} onChange={(text) => setList((l) => l.map((o) => (o.id === c.id ? { ...o, params: o.params.with(i, text) } : o)))} />),
              <IconButton icon="trash" label={`Remove ${c.name}`} onClick={() => setList((l) => l.filter((o) => o.id !== c.id))} />,
            ]} />
          ))}
        </Table>
      )}
      <div className="fx g8"><Button variant="primary" onClick={save}>Save</Button><Button onClick={() => void add()}>Add a command</Button></div>
    </div>
  )
}
