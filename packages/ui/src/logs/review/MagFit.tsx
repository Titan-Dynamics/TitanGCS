/** Compass calibrations worked out from a flight. ArduPilot's MAGFit: what the compasses read against the earth's field there, turned by the vehicle's attitude. */
import { useMemo, useState } from 'react'
import type { MagFitResult, MagFitted, MagSetup, OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import { calibrationParams, compassNames } from '@tgcs/core/logs/magfit.ts'
import { choicesOf } from '@tgcs/core/params/metadata.ts'
import { busOf, typeOf } from '@tgcs/core/setup/device-id.ts'
import { wrap180 } from '@tgcs/core/util/math.ts'
import { significant } from '@tgcs/core/util/number.ts'
import { Button, Card, KeyValue, NumberField, Radios, Segmented, Select } from '../../components/index.ts'
import { useMeta } from '../../params/index.ts'
import { PlotLegend, plotColor, TimePlot, type PlotSeries, type Range } from '../../plots/index.ts'
import { services } from '../../stores/index.ts'
import { useAsked } from '../use-log.ts'
import { saveParams } from './filter-params.ts'
import { inMs, Overview, ReviewShell, SINCE, useReview, useWorked, YROOM } from './shared.tsx'

const HINT = 'Open a log of a flight that turned through as many directions as it could, in figures of eight'
const KINDS = { existing: 'Existing', offsets: 'Offsets', scale: 'Offsets, scale', iron: 'Offsets, iron' } as const
const keyOf = (f: Pick<MagFitted, 'kind' | 'motor'>) => `${f.kind}${f.motor ? ' current' : ''}`
type Fix = 'keep' | 'square' | 'all'
type Use = 'same' | 'use' | 'off'

export default function MagFit() {
  const review = useReview(), { info } = review
  const setup = useAsked<MagSetup | undefined>(info?.id, true, (id) => services.call('logs.magSetup', { id }), undefined)
  const missing = !setup ? undefined : !setup.compasses.length ? 'The log has no compass readings.' : !setup.attitudes.length ? 'The log has no attitude as a quaternion (XKQ, NKQ or AHR2).' : undefined
  return info && setup && !missing ? <Fitted key={info.id} info={info} setup={setup} review={review} /> : <ReviewShell review={review} hint={HINT} missing={missing} busy={info && !setup ? -1 : undefined}>{null}</ReviewShell>
}

function Fitted({ info, setup, review }: { info: OpenLogInfo; setup: MagSetup; review: ReturnType<typeof useReview> }) {
  const all = useMemo((): Range => [info.start / 1000, info.end / 1000], [info]), [view, setView] = useState<Range>()
  const [compass, setCompass] = useState(setup.compasses[0]!.compass), [attitude, setAttitude] = useState(setup.attitude!), [[lat, lng], setPlace] = useState<readonly [number?, number?]>(setup.place ?? [])
  const [fixes, setFixes] = useState<Readonly<Record<string, Fix>>>({}), [uses, setUses] = useState<Readonly<Record<string, Use>>>({}), [chosen, setChosen] = useState<Readonly<Record<string, string>>>({})
  const mounts = Object.fromEntries(Object.entries(fixes).filter((f): f is [string, 'square' | 'all'] => f[1] !== 'keep'))
  const { value: result, busy, error } = useWorked(lat !== undefined && lng !== undefined ? info.id : undefined, JSON.stringify([view, attitude, lat, lng, mounts]), (o) => services.call('logs.magFit', { id: info.id, attitude, lat: lat!, lng: lng!, mounts, ...inMs(view) }, o))
  const found = result?.compasses.find((c) => c.compass === compass), own = setup.compasses.find((c) => c.compass === compass)!
  /** the first that could be fitted, until another is picked */
  const fitOf = (c: MagFitResult['compasses'][number]): MagFitted => {
    const there = c.fits.filter((f) => f.calibration)
    return there.find((f) => keyOf(f) === chosen[c.compass]) ?? there.find((f) => f.kind !== 'existing' && !f.motor) ?? c.fits[0]!
  }
  const save = () => {
    const fits = (result?.compasses ?? []).map((c) => ({ compass: c.compass, fit: fitOf(c) })), taken = fits.filter((f) => f.fit.kind !== 'existing'), motor = taken.some((f) => f.fit.motor)
    // the kind of motor compensation is one for all compasses: it stays while one that is left as it was has any
    const left = fits.some((f) => f.fit.kind === 'existing' && f.fit.calibration!.motor.some((v) => v !== 0))
    void saveParams('magfit.param', [
      ...taken.flatMap((f) => calibrationParams(f.compass, f.fit.calibration!)), ...Object.entries(uses).filter(([, u]) => u !== 'same').map(([n, u]): [string, number] => [compassNames(Number(n)).use, u === 'use' ? 1 : 0]),
      ...(motor ? [['COMPASS_MOTCT', 2] as [string, number]] : taken.length && !left ? [['COMPASS_MOTCT', 0] as [string, number]] : []),
    ])
  }
  const fit = found && fitOf(found), nothing = !(result?.compasses.some((c) => fitOf(c).kind !== 'existing') || Object.values(uses).some((u) => u !== 'same'))
  return (
    <ReviewShell review={review} hint={HINT} busy={busy} tools={<>
      {setup.compasses.length > 1 && <Segmented look="accent" label="Compass" value={compass} onChange={setCompass} options={setup.compasses.map((c) => ({ value: c.compass, label: `Compass ${c.compass}` }))} />}
      <label className="fx g6 s12" data-tip="What the vehicle’s true attitude is taken from">Attitude<Select small label="Attitude" width={84} value={attitude} onChange={setAttitude} options={setup.attitudes.map((a) => ({ value: a.id, label: a.label }))} /></label>
      <label className="fx g6 s12" data-tip="The place the earth’s field is looked up for">Latitude<NumberField small aria-label="Latitude" width={104} decimals={5} min={-90} max={89.99} value={lat} onChange={(v) => setPlace([v, lng])} /></label>
      <label className="fx g6 s12">Longitude<NumberField small aria-label="Longitude" width={104} decimals={5} min={-180} max={179.99} value={lng} onChange={(v) => setPlace([lat, v])} /></label>
    </>}>
      <Overview info={info} all={all} view={view} onView={setView} />
      <div className="fx g8 grow lt-main">
        {found && fit ? <Graphs found={found} fit={fit} result={result!} all={all} view={view} onView={setView} />
          : <div className="grow lb none t3 s12">{error ?? (lat === undefined || lng === undefined ? 'Enter where it flew' : busy !== undefined ? '' : 'There are too few readings')}</div>}
        <div className="col g8 lt-side">
          <div className="fx g6 wrap"><Button size="small" disabled={nothing} tip="Save the calibrations picked, of every compass, as a parameter file" onClick={save}>Save</Button></div>
          <Card title={`Compass ${compass}`} end={<span className="t3 s12">{[typeOf('COMPASS_DEV_ID', own.id), busOf(own.id)].filter(Boolean).join(', ')}</span>}>
            <KeyValue name="Mounted" value={own.external ? 'External' : 'Internal'} />
            <KeyValue name="Healthy" value={<span className={own.healthy ? undefined : 'yl'}>{own.healthy ? 'Yes' : 'Not always'}</span>} />
            <KeyValue name="Coverage" tip="Of all directions, those it was turned to. More of them make for a surer fit." value={found ? `${Math.round(found.coverage * 100)}%` : '-'} />
            {found?.mounted && <Mount found={found} set={own.existing.orientation} fix={fixes[compass] ?? 'keep'} onFix={(f) => setFixes({ ...fixes, [compass]: f })} />}
            <KeyValue name="Use" tip={compassNames(compass).use}><Select small label="Use" width={150} value={uses[compass] ?? 'same'} onChange={(u) => setUses({ ...uses, [compass]: u })} options={[{ value: 'same', label: `As it is (${own.use ? 'on' : 'off'})` }, { value: 'use', label: 'On' }, { value: 'off', label: 'Off' }]} /></KeyValue>
          </Card>
          {found && fit && <>
            <Card title="Calibrations" end={<span className="t3 s12" data-tip="How far the field is from the earth’s, on average">Error, mGauss</span>}>
              <Calibrations found={found} fit={fit} onPick={(k) => setChosen({ ...chosen, [compass]: k })} />
            </Card>
            <Card title="Parameters">
              {calibrationParams(compass, fit.calibration!).map(([name, value], i) => {
                const was = calibrationParams(compass, found.fits[0]!.calibration!)[i]![1], changed = String(significant(was, 4)) !== String(significant(value, 4))
                return <KeyValue key={name} name={<span className={changed ? 'b cy' : undefined}>{name}</span>} tip={changed ? `Was ${significant(was, 4)}` : undefined} value={String(significant(value, 4))} />
              })}
            </Card>
          </>}
        </div>
      </div>
    </ReviewShell>
  )
}

function Mount({ found, set, fix, onFix }: { found: MagFitResult['compasses'][number]; set: number; fix: Fix; onFix: (f: Fix) => void }) {
  const options = choicesOf(useMeta()('COMPASS_ORIENT'))?.all, name = (n: number) => options?.find((o) => o.value === n)?.name ?? String(n), { best, wrong, ratio } = found.mounted!
  return (
    <>
      <KeyValue name="Orientation" tip="COMPASS_ORIENT" value={name(set)} />
      {(wrong || fix !== 'keep') && (
        <KeyValue name={<span className={wrong ? 'yl' : undefined}>{wrong ? `Fits ${name(best)}` : 'Right as it is'}</span>} tip={`${significant(ratio, 2)} times better than the next`}>
          <Select small label="Orientation" width={150} value={fix} onChange={onFix} options={[{ value: 'keep', label: 'Keep' }, { value: 'square', label: 'Fix, by 90°' }, { value: 'all', label: 'Fix, by 45°' }]} />
        </KeyValue>
      )}
    </>
  )
}
function Calibrations({ found, fit, onPick }: { found: MagFitResult['compasses'][number]; fit: MagFitted; onPick: (key: string) => void }) {
  const there = found.fits.filter((f) => f.calibration), none = found.fits.length - there.length
  return (
    <>
      <Radios label="Calibrations" value={keyOf(fit)} onChange={onPick} options={there.map((f) => ({ value: keyOf(f), label: <span className="fx g8"><span className="lt-fit">{KINDS[f.kind]}{f.motor ? ', current' : ''}</span><span className="n t2">{f.error!.toFixed(1)}</span></span> }))} />
      {none > 0 && <span className="t3 s12" data-tip="They came out as what no compass has. Turn through more directions.">{none} could not be fitted</span>}
    </>
  )
}

const LINES: PlotSeries[] = [{ label: 'Expected', color: '--t2', width: 2, alpha: 0.7 }, { label: 'Existing', color: plotColor(0), width: 1.5 }, { label: 'New', color: plotColor(1), width: 1.5 }]
function Graphs({ found, fit, result, ...plot }: { found: MagFitResult['compasses'][number]; fit: MagFitted; result: MagFitResult; all: Range; view: Range | undefined; onView: (v: Range | undefined) => void }) {
  const graphs = useMemo(() => {
    const x = Array.from(found.times, (t) => t / 1000), was = found.fits[0]!.lines!, now = fit.kind === 'existing' ? undefined : fit.lines, lines = now ? LINES : LINES.slice(0, 2)
    const length = (f: readonly Float64Array[]) => Array.from(f[0]!, (v, i) => Math.hypot(v, f[1]![i]!, f[2]![i]!)), two = (a: number[], b: number[] | undefined) => [x, a, ...(b ? [b] : [])]
    return [
      ...['X', 'Y', 'Z'].map((title, a) => ({ title, unit: 'mGauss', lines, data: [x, ...[found.field, was.field, ...(now ? [now.field] : [])].map((f) => Array.from(f[a]!))] })),
      { title: 'Strength', unit: 'mGauss', lines, data: [x, x.map(() => result.strength), length(was.field), ...(now ? [length(now.field)] : [])] },
      { title: 'Error', unit: 'mGauss', lines: lines.slice(1), data: two(Array.from(was.error), now && Array.from(now.error)) },
      { title: 'Heading', unit: 'off from the attitude, °', lines: lines.slice(1), data: two(Array.from(was.heading, wrap180), now && Array.from(now.heading, wrap180)) },
      ...(result.current ? [{ title: 'Battery current', unit: 'A', lines: [{ label: 'Current', color: plotColor(3), width: 1.5 }], data: [Array.from(result.current.x, (t) => t / 1000), Array.from(result.current.y)] }] : []),
    ]
  }, [found, fit, result])
  return (
    <div className="lt-page grow">
      {graphs.map((g) => (
        <section key={g.title} className={`col g4 la-graph${g.title === 'Battery current' ? ' lt-wide' : ''}`} aria-label={g.title}>
          <div className="fx g10"><span className="b s12 lt-name">{g.title}</span><span className="t3 s12 lt-name">{g.unit}</span>{g.lines.length > 1 && <PlotLegend items={g.lines.map(({ label, color }) => ({ label, color }))} />}</div>
          <TimePlot {...plot} {...SINCE} label={g.title} sync="magfit" series={g.lines} data={g.data} yRoom={YROOM} yText={(y) => String(significant(y, 3))} />
        </section>
      ))}
    </div>
  )
}
