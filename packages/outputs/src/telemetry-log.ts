import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { LogWriter } from '@tgcs/core/host/link-host.ts'
import { fileStamp, freeName } from '@tgcs/core/util/time.ts'

/** TP MainV2.doConnect: "yyyy-MM-dd HH-mm-ss", with -1, -2 and so on when there is one already. */
export const logName = (dir: string, at: Date, exists: (path: string) => boolean = existsSync): string =>
  freeName(join(dir, fileStamp(at)), (n) => exists(`${n}.tlog`) || exists(`${n}.rlog`))

/** Opens a .tlog and its .rlog. A disk that fails stops the log, not the link. */
export function createLog(dir: string | undefined, failed: (message: string) => void = () => {}): LogWriter | undefined {
  if (!dir) return undefined
  mkdirSync(dir, { recursive: true })
  const name = logName(dir, new Date())
  // wx: never over somebody's log
  const tlog = createWriteStream(`${name}.tlog`, { flags: 'wx' }), rlog = createWriteStream(`${name}.rlog`, { flags: 'wx' })
  for (const s of [tlog, rlog]) s.on('error', (e) => failed(`Cannot write the telemetry log: ${e.message}`))
  return {
    path: `${name}.tlog`,
    // copied: a transport may use its buffer again before the disk has it
    write: (b) => void (tlog.writable && tlog.write(Uint8Array.from(b))),
    writeRaw: (b) => void (rlog.writable && rlog.write(Uint8Array.from(b))),
    close: () => {
      tlog.end()
      rlog.end()
    },
  }
}
