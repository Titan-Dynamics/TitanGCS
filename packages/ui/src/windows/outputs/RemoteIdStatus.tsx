import type { RemoteIdState } from '@tgcs/core/api/remoteid.ts'
import { Dot } from '../../components/index.ts'
import { useHostState } from '../../stores/follow.ts'
import { link } from '../../stores/index.ts'
import { showWindow } from '../WindowHost.tsx'

/** On the FLY map once a transmitter was heard. TP Plugins/OpenDroneID2/OpenDroneID_Map_Status.cs; a press opens the window, where the emergency is. */
export function RemoteIdStatus() {
  const state = useHostState<RemoteIdState | undefined>(() => link.call('remoteid.state', {}), (take) => link.on('remoteid', take), undefined)
  if (!state?.status.text || (!state.found && !state.emergency)) return null
  const { text, tone } = state.status
  return <button type="button" className="card s12" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, padding: '4px 10px', width: 'fit-content', pointerEvents: 'auto' }} onClick={() => showWindow('remoteid')}><Dot {...(tone !== 'off' && { tone })} />{text}</button>
}
