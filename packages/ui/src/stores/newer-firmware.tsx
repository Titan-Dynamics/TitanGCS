/** After a connect, the newest official firmware is named when it is newer than the vehicle's. TP MainV2.cs doConnect and Common.MessageShowAgain. */
import './newer-firmware.css'
import { useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import type { NewerFirmware } from '@tgcs/core/firmware/newer.ts'
import { sleep } from '@tgcs/core/util/time.ts'
import { Button, LinkButton } from '../components/Button.tsx'
import { Card } from '../components/Card.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { Dialog } from '../components/Dialog.tsx'
import { ask } from '../components/dialogs.tsx'
import { Icon } from '../theme/Icon.tsx'
import { desktop, services } from './clients.ts'
import { readSetting, writeSetting } from './settings.ts'
import { useParam, useVehicles, vehicleIcon } from './vehicles.ts'

export const RELEASE_NOTES = 'https://discuss.ardupilot.org/tags/stable-release'
/** What "Show me again" is kept by: with the version in it, so that one that is newer still is shown */
export const noticeTitle = (n: NewerFirmware): string => `New Firmware-${n.vehicleType} ${n.version}`
/** TP Common.MessageShowAgain */
export const showAgainKey = (title: string): string => `SHOWAGAIN_${title.replace(/[ +\-.]/g, '_')}`
/** What a vehicle runs, of "ArduPlane V4.6.0-dev (3fc7011a)" */
export const runningVersion = (versionString: string): string => /\d+\.\d+[\w.-]*/.exec(versionString)?.[0] ?? ''

/** the version string comes with the banner, a moment after the heartbeat */
const WAIT = 30_000

export async function checkNewerFirmware(vehicle: VehicleInfo): Promise<void> {
  const end = Date.now() + WAIT
  let v = vehicle
  while (!v.versionString && Date.now() < end) {
    await sleep(500)
    const now = useVehicles.getState().vehicles[vehicle.key]
    if (!now) return
    v = now
  }
  if (!v.versionString) return
  // TP: any failure, as no internet, is quiet
  const newer = await services.call('firmware.newer', { versionString: v.versionString }).catch(() => null)
  if (!newer) return
  const key = showAgainKey(noticeTitle(newer))
  if (readSetting(key, true)) await showNotice(v, newer, (again) => { if (!again) writeSetting(key, false) })
}

export const showNotice = (v: VehicleInfo, newer: NewerFirmware, onClose: (again: boolean) => void): Promise<void> =>
  ask<void>((done) => <Notice vehicle={v} newer={newer} onClose={(again) => { onClose(again); done() }} />)

function Notice({ vehicle, newer, onClose }: { vehicle: VehicleInfo; newer: NewerFirmware; onClose(again: boolean): void }) {
  // the tick is kept also when the window is closed
  const [again, setAgain] = useState(true)
  const quad = useParam('Q_ENABLE', vehicle.key)?.value === 1
  return (
    <Dialog
      title="New Firmware" width={400} onClose={() => onClose(again)}
      footer={<>
        <Button variant="primary" data-autofocus onClick={() => onClose(again)}>OK</Button>
        <span className="grow" />
        <Checkbox small checked={again} onChange={setAgain}>Show me again</Checkbox>
      </>}
    >
      <Card row className="new-fw">
        <span className="pic"><Icon name={vehicleIcon(vehicle, quad)} size={28} /></span>
        <div className="col grow"><span className="h2">{`${newer.vehicleType} ${newer.version}`}</span><span className="t2 s12">{`You have ${runningVersion(vehicle.versionString)}`}</span></div>
        <LinkButton onClick={() => void desktop.call('shell.openExternal', { url: RELEASE_NOTES })}>Release Notes</LinkButton>
      </Card>
    </Dialog>
  )
}
