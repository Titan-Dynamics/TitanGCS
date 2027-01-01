/** The handlers of core/src/api/services-logs.ts. */
import type { GyroInfo, logsServicesMethods } from '@tgcs/core/api/services-logs.ts'
import { parseExpression } from '@tgcs/core/logs/expression.ts'
import { logEvents, logMissions, logModes, logParams, logPhotos, logTracks, paramValues, thin } from '@tgcs/core/logs/index.ts'
import { analyzeLog } from '@tgcs/core/logs/analysis.ts'
import { filterReview, gyroInfo, gyroSpectrogram, gyroWindows, type GyroWindows } from '@tgcs/core/logs/filter-review.ts'
import { trackingOf, type Tracking } from '@tgcs/core/logs/notch-tracking.ts'
import { pidData, pidReview, pidSources, pidSpectrogram, type PidData } from '@tgcs/core/logs/pid.ts'
import { fftSources, samplesOf, spectrogram, spectrum, wavSamples } from '@tgcs/core/logs/fft.ts'
import { drain, drive, type DataLog } from '@tgcs/core/logs/format.ts'
import { hardwareReport } from '@tgcs/core/logs/hardware.ts'
import { magOffsets } from '@tgcs/core/logs/mag.ts'
import { magFit, magSetup } from '@tgcs/core/logs/magfit.ts'
import { itemsFor, presets } from '@tgcs/core/logs/presets.ts'
import type { CallContext, Handlers } from '@tgcs/core/rpc/index.ts'
import type { Progress } from '@tgcs/core/api/link.ts'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Fetch } from '../http.ts'
import { pause } from '../pause.ts'
import { convertLogs, withLog } from './convert.ts'
import { LogDocs } from './docs.ts'
import { LogIndex } from './log-index.ts'
import { LogSessions } from './sessions.ts'

export interface LogServicePlatform {
  dataDir: string
  logDir: string
  fetch: Fetch
  signal: AbortSignal
  offline: () => boolean
}
export function logService(p: LogServicePlatform): { handlers: Handlers<typeof logsServicesMethods>; stop: () => void } {
  const logs = new LogSessions()
  const docs = new LogDocs(join(p.dataDir, 'logmessages'), p.fetch, p.signal, p.offline)
  const index = new LogIndex(p.logDir, join(p.dataDir, 'logindex.json'))
  const run = <T>(steps: Generator<number, T>, text: string, ctx: CallContext<Progress>): Promise<T> =>
    drive(steps, { signal: ctx.signal, pause, onProgress: (d) => ctx.progress({ percent: d * 100, text }) })
  // a controller's samples are read once for each log that is open: its spectra are asked for again with each part that is looked at
  const kept = new WeakMap<object, Map<string, unknown>>()
  const keep = async <T>(id: string, key: string, make: (log: DataLog) => T | Promise<T>, most = 8): Promise<T> => {
    const log = logs.log(id), known = kept.get(log) ?? new Map<string, unknown>()
    kept.set(log, known)
    if (known.has(key)) return known.get(key) as T
    const value = await make(log)
    while (known.size >= most) known.delete(known.keys().next().value!)
    known.set(key, value)
    return value
  }
  const controller = (id: string, axis: string, ctx: CallContext<Progress>): Promise<PidData> => keep(id, `pid ${axis}`, (log) => run(pidData(log, axis), 'Reading the samples', ctx))
  const gyros = (id: string): Promise<GyroInfo> => keep(id, 'gyros', gyroInfo)
  const tracking = (id: string): Promise<Tracking> => keep(id, 'tracking', (log) => trackingOf(log, paramValues(log)))
  const gyro = async (id: string, q: { kind: string; sensor: number; size: number }, after: boolean, ctx: CallContext<Progress>): Promise<GyroWindows | undefined> => {
    const source = (await gyros(id)).sources.find((s) => s.kind === q.kind && s.sensor === q.sensor && s.after === after)
    return source && keep(id, `gyro ${source.id} ${q.size}`, (log) => run(gyroWindows(log, source, q.size), 'Reading the samples', ctx))
  }
  return {
    stop: () => logs.closeAll(),
    handlers: {
      'logs.open': async ({ path }, ctx) => {
        const info = await logs.open(path, ctx), close = () => void logs.close(info.id)
        // a window that is closed, or crashed, closes no log: Windows would keep the file from being moved until the app ends
        if (ctx.closed?.aborted) close()
        else ctx.closed?.addEventListener('abort', close, { once: true })
        return info
      },
      'logs.close': ({ id }) => logs.close(id),
      'logs.series': async (q, ctx) => ({ series: await logs.drawn(q, ctx) }),
      'logs.rows': (q) => logs.rows(q),
      'logs.rowAt': (q) => ({ row: logs.rowAt(q) }),
      'logs.modes': ({ id }) => logModes(logs.log(id)),
      'logs.events': ({ id }) => logEvents(logs.log(id)),
      'logs.params': ({ id }) => logParams(logs.log(id)),
      'logs.map': ({ id, most }) => {
        const log = logs.log(id)
        return { tracks: logTracks(log).map((t) => ({ ...t, points: thin(t.points, most) })), photos: logPhotos(log), missions: logMissions(log) }
      },
      'logs.presets': ({ id, all }) => {
        const log = logs.log(id)
        return presets().map((g) => ({ name: g.name, description: g.description, items: itemsFor(log, g) })).filter((g) => all || g.items.length > 0)
      },
      'logs.checkExpression': ({ expression }) => {
        try {
          parseExpression(expression)
          return null
        } catch (e) {
          return (e as Error).message
        }
      },
      'logs.docs': ({ id }) => {
        const { vehicle, firmware } = logs.info(id)
        return docs.get(vehicle, firmware ?? undefined)
      },
      'logs.fftSources': ({ id }) => fftSources(logs.log(id)),
      'logs.fft': async ({ id, source, size, from, to }, ctx) => {
        const samples = await run(samplesOf(logs.log(id), source, from, to), 'Reading the samples', ctx)
        return run(spectrum(samples, size), 'Working out the spectrum', ctx)
      },
      'logs.fftWav': async ({ path, size }) => drain(spectrum(wavSamples(await readFile(path)), size)),
      'logs.spectrogram': async ({ id, source, axis, size, from, to }, ctx) => {
        const samples = await run(samplesOf(logs.log(id), source, from, to), 'Reading the samples', ctx)
        return run(spectrogram(samples, axis, size), 'Working out the spectrogram', ctx)
      },
      'logs.pidSources': ({ id }) => pidSources(logs.log(id)),
      'logs.pidAxis': async ({ id, axis }, ctx) => (await controller(id, axis, ctx)).axis,
      'logs.pid': async ({ id, axis, size, from, to }, ctx) => run(pidReview(await controller(id, axis, ctx), size, from, to), 'Working out the spectrum', ctx),
      'logs.pidSpectrogram': async ({ id, axis, key, size }, ctx) => run(pidSpectrogram(await controller(id, axis, ctx), key, size), 'Working out the spectrogram', ctx),
      'logs.gyros': ({ id }) => gyros(id),
      'logs.filterReview': async ({ id, settings, from, to, ...q }, ctx) => {
        const before = await gyro(id, q, false, ctx), after = await gyro(id, q, true, ctx)
        if (!before && !after) throw new Error('The log has no such gyro')
        return run(filterReview(before, after, settings, await tracking(id), from, to), 'Working out the spectrum', ctx)
      },
      'logs.gyroSpectrogram': async ({ id, axis, after, settings, ...q }, ctx) => {
        const windows = await gyro(id, q, after, ctx)
        if (!windows) throw new Error('The log has no such gyro')
        return run(gyroSpectrogram(windows, axis, settings, await tracking(id)), 'Working out the spectrogram', ctx)
      },
      'logs.magSetup': ({ id }) => keep(id, 'compasses', magSetup),
      'logs.magFit': ({ id, ...q }, ctx) => run(magFit(logs.log(id), q), 'Fitting the compasses', ctx),
      'logs.hardware': ({ id }, ctx) => keep(id, 'hardware', (log) => run(hardwareReport(log), 'Reading the log', ctx)),
      'logs.analyze': ({ id }, ctx) => {
        const { name, size } = logs.info(id)
        return run(analyzeLog(logs.log(id), name, size), 'Analyzing the log', ctx)
      },
      'logs.magOffsets': ({ path }, ctx) => withLog(resolve(path), ctx, 'Reading the compasses', 0.5, (log) => magOffsets(log)),
      'logs.convert': (q, ctx) => convertLogs(q, ctx),
      'logs.index': ({ folder }, ctx) => index.list(ctx, folder),
      'logs.delete': async ({ paths, folder }) => {
        for (const path of paths) await logs.closePath(path)
        return index.remove(paths, folder)
      },
    },
  }
}
