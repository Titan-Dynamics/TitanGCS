import './maps.css'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { OfflineArea, OfflineAreaStats, OfflinePreview } from '@tgcs/core/api/services.ts'
import { Button, cx, Dialog, EmptyState, prompt, showError, showMessage, withProgress } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { reloadMap, showAreaOnMap, useMapArea } from '../../map/area.ts'
import { useProviders } from '../../map/MapView.tsx'
import { can, tileUrl } from '../../stores/browser.ts'
import { followHost } from '../../stores/follow.ts'
import { desktop, readSetting, services, writeSetting } from '../../stores/index.ts'
import { forgetCounted, recount, useCounted } from './CacheSize.tsx'
import { downloadArea } from './DownloadArea.tsx'
import { coverage, day, formatSize, importText, packName, packText, percent, plural, sizeText, spaced, whole } from './text.ts'

const PACK = [{ name: 'Offline map pack', extensions: ['mappack'] }, { name: 'All files', extensions: ['*'] }]
const SIDE = 4
const last = (path: string): string => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))

/** Every map area on this computer, with what there is of it. TP OfflineMapsForm.cs */
export default function OfflineMaps() {
  const providers = useProviders()
  const [areas, setAreas] = useState<readonly OfflineArea[]>()
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const round = useCounted((s) => s.round), stats = useCounted((s) => s.stats)
  const anchor = useRef<string>(undefined)
  const list = useRef<HTMLDivElement>(null)
  // the area picked or shown for it goes with the window (Alt and a click still drops it with the window open)
  useEffect(() => () => {
    useMapArea.setState({ selected: undefined })
    forgetCounted()
  }, [])

  useEffect(() => followHost<readonly OfflineArea[]>({
    ask: () => services.call('offline.areas', {}),
    listen: (take) => services.on('offlineAreas', (a) => {
      take(a)
      recount()
    }),
    take: (found) => {
      setAreas(found)
      setChosen((was) => {
        const kept = found.filter((a) => was.has(a.id)).map((a) => a.id)
        return new Set(kept.length ? kept : found.slice(0, 1).map((a) => a.id))
      })
    },
    failed: (e) => void showError('Offline Maps', e),
  }), [])
  // counting walks the disk: one area after the other, and the list is there meanwhile
  useEffect(() => {
    if (!areas) return
    let gone = false
    void (async () => {
      for (const a of areas) {
        const s = await services.call('offline.stats', { id: a.id }).catch(() => undefined)
        if (gone) return
        if (s) useCounted.setState((was) => ({ stats: { ...was.stats, [a.id]: s } }))
      }
      const cache = await services.call('tiles.cacheSize', {}).catch(() => undefined)
      if (!gone) useCounted.setState({ cache })
    })()
    return () => { gone = true }
  }, [areas, round])

  if (!areas) return null
  const picked = areas.filter((a) => chosen.has(a.id))
  const one = picked.length === 1 ? picked[0] : undefined
  const known = (a: OfflineArea) => providers.length === 0 || providers.some((p) => p.id === a.provider || p.layers?.includes(a.provider))
  const guard = (work: () => Promise<unknown>) => () => void work().catch((e: unknown) => showError('Offline Maps', e))

  const rename = guard(async () => {
    if (!one) return
    const name = await prompt({ title: 'Rename area', label: 'Name:', value: one.name, action: 'Rename', check: (t) => (t.trim() ? undefined : 'Enter a name') })
    if (name) await services.call('offline.rename', { id: one.id, name: name.trim() })
  })
  const save = guard(async () => {
    if (!picked.length) return
    const folder = readSetting('OfflineMapsLastDir', '')
    const file = await desktop.call('file.choosePath', { title: 'Export offline maps', filters: PACK, directory: false, save: packName(picked.map((a) => a.name)), ...(folder && { folder }) })
    if (!file) return
    writeSetting('OfflineMapsLastDir', last(file))
    const r = await withProgress('Exporting offline maps', (w) => services.call('offline.export', { ids: picked.map((a) => a.id), file }, w))
    if (!r.cancelled) await showMessage('Offline Maps', `Exported ${plural(picked.length, 'area')} to\n${file}\n(${plural(r.tiles, 'tile')}, ${formatSize(r.bytes)})`)
  })
  const load = guard(async () => {
    const folder = readSetting('OfflineMapsLastDir', '')
    const file = await desktop.call('file.choosePath', { title: 'Import offline maps', filters: PACK, directory: false, ...(folder && { folder }) })
    if (!file) return
    writeSetting('OfflineMapsLastDir', last(file))
    const info = await services.call('offline.inspect', { file }).catch((e: unknown) => {
      throw new Error(`This file is not a readable offline map pack.\n${e instanceof Error ? e.message : String(e)}`)
    })
    if (!info.tiles) return showMessage('Offline Maps', 'No map tiles were found in this file.')
    if (!(await question('Import offline maps', packText(info, providers), [['Import', true]]))) return
    const r = await withProgress('Importing offline maps', (w) => services.call('offline.import', { file, overwrite: false }, w))
    reloadMap()
    recount()
    await showMessage('Offline Maps', importText(r))
  })
  const remove = guard(async () => {
    if (!picked.length) return
    const counted = await Promise.all(picked.map((a) => services.call('offline.stats', { id: a.id })))
    const tiles = counted.reduce((n, s) => n + s.tiles, 0)
    const bytes = counted.reduce((n, s) => n + s.bytes, 0)
    const what = one ? `“${one.name}”` : `${picked.length} areas`
    const answer = await question('Delete', tiles
      ? `Remove ${what} from the offline maps list?\n\nTheir ${plural(tiles, 'cached tile')} (${formatSize(bytes)}) can stay: the map still uses them, they are just no longer listed here. Deleting them frees the space; tiles shared with an overlapping area go too.`
      : `Remove ${what} from the offline maps list?`,
    tiles ? [['Remove and Keep Tiles', 'list'], ['Delete Tiles Too', 'tiles', 'danger']] : [['Remove', 'list']])
    if (!answer) return
    await withProgress(answer === 'tiles' ? 'Deleting cached tiles' : 'Offline Maps', async (w) => {
      for (const a of picked) {
        if (w.signal.aborted) return
        await services.call('offline.remove', { id: a.id, tiles: answer === 'tiles' }, w)
      }
    })
    if (answer === 'tiles') reloadMap()
    recount()
  })

  const pick = (id: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const from = areas.findIndex((a) => a.id === anchor.current)
    const to = areas.findIndex((a) => a.id === id)
    if (e.shiftKey && from >= 0) return setChosen(new Set(areas.slice(Math.min(from, to), Math.max(from, to) + 1).map((a) => a.id)))
    anchor.current = id
    if (!e.ctrlKey && !e.metaKey) return setChosen(new Set([id]))
    setChosen((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  const keys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      const at = areas.findIndex((a) => a.id === (anchor.current ?? picked[0]?.id))
      const to = areas[Math.min(areas.length - 1, Math.max(0, at + step))]
      if (to) {
        pick(to.id, { ctrlKey: false, metaKey: false, shiftKey: false })
        list.current?.querySelector(`[data-id="${to.id}"]`)?.scrollIntoView({ block: 'nearest' })
      }
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) setChosen(new Set(areas.map((a) => a.id)))
    else if (e.key === 'Delete' || e.key === 'Backspace') remove()
    else if (e.key === 'Enter' && one) showAreaOnMap(one.area)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const add = <Button size="small" variant="primary" icon="plus" onClick={() => void downloadArea()}>New</Button>
  const bring = <Button size="small" title="Areas and tiles from a .mappack file" onClick={load}>Import</Button>
  return (
    <div className="col g12 offline-maps">
      {areas.length === 0 ? <EmptyState icon="layers" title="No offline maps" actions={<>{add}{bring}</>} /> : <>
        <div className="fx g6 wrap">
          {bring}
          {can.folders && <Button size="small" disabled={!picked.length} title="To a .mappack file, with the tiles" onClick={save}>Export</Button>}
          <Button size="small" disabled={!one} onClick={rename}>Rename</Button>
          <Button size="small" variant="danger-text" disabled={!picked.length} onClick={remove}>Delete</Button>
          <span className="grow" />
          {add}
        </div>
        <div ref={list} className="areas col g6" role="listbox" aria-label="Offline map areas" aria-multiselectable tabIndex={0} onKeyDown={keys}>
          {areas.map((a) => (
            <div key={a.id} data-id={a.id} role="option" aria-selected={chosen.has(a.id)} className={cx('card row-card', chosen.has(a.id) && 'seld')}
              title={known(a) ? undefined : 'No map source with this name exists on this computer, so these tiles cannot be shown.'}
              onClick={(e) => pick(a.id, e)} onDoubleClick={() => showAreaOnMap(a.area)}>
              <Preview area={a} known={known(a)} round={round} />
              <Facts area={a} stats={stats[a.id]} />
            </div>
          ))}
        </div>
      </>}
    </div>
  )
}

function question<T>(title: string, text: string, answers: readonly (readonly [string, T, 'danger'?])[]): Promise<T | null> {
  return ask<T | null>((done) => (
    <Dialog title={title} width={520} onClose={() => done(null)} footer={<>
      {answers.map(([label, value, danger], i) => <Button key={label} variant={danger ?? (i === 0 ? 'primary' : 'default')} onClick={() => done(value)}>{label}</Button>)}
      <Button onClick={() => done(null)}>Cancel</Button>
    </>}><p style={{ whiteSpace: 'pre-wrap' }}>{text}</p></Dialog>
  ))
}

function Facts({ area, stats }: { area: OfflineArea; stats: OfflineAreaStats | undefined }) {
  const share = stats && coverage(stats)
  return (
    <div className="col g4 grow">
      <div className="fx g12"><span className="b s14 grow el">{area.name}</span><span className="n s14 nw">{stats ? formatSize(stats.bytes) : 'counting'}</span></div>
      <div className="fx g12"><span className="t2 grow el">{area.provider}</span>
        {stats && share !== undefined && <span className="n nw">{spaced(stats.tiles)} / {spaced(stats.expected)} <span className={whole(share) ? 'gn' : 'yl'}>{percent(share)}</span></span>}</div>
      <div className="fx g12 t2"><span className="nw">{`Zoom ${area.minZoom}-${area.maxZoom}`}</span><span className="el">{sizeText(area.area)}</span></div>
      <div className="fx g12 t3 s12"><span className="nw">{day(area.created, true)}</span><span className="el">{area.source}</span></div>
    </div>
  )
}

/** The tiles that are on disk, filling a square, and hatching for those that aren't. TP OfflineMapPack.RenderPreview */
function Preview({ area, known, round }: { area: OfflineArea; known: boolean; round: number }) {
  // the last one's stays until this one's is there
  const [p, setP] = useState<OfflinePreview | null | 'failed'>()
  const { id } = area
  useEffect(() => {
    let gone = false
    services.call('offline.preview', { id, maxTilesPerSide: SIDE }).then((r) => { if (!gone) setP(r) }, () => { if (!gone) setP('failed') })
    return () => { gone = true }
  }, [id, round])
  const drawn = p && p !== 'failed' && known ? p : undefined
  if (!drawn?.present.length) return <div className="preview cap" aria-hidden>{p === undefined ? '' : drawn ? 'No tiles yet' : 'No preview'}</div>
  const columns = drawn.x2 - drawn.x1 + 1, rows = drawn.y2 - drawn.y1 + 1
  return (
    <div className="preview" aria-hidden>
      <div style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, aspectRatio: `${columns} / ${rows}`, ...(columns >= rows ? { height: '100%' } : { width: '100%' }) }}>
        {Array.from({ length: columns * rows }, (_, i) => {
          const x = drawn.x1 + (i % columns)
          const y = drawn.y1 + Math.floor(i / columns)
          const here = drawn.present.filter(([, px, py]) => px === x && py === y)
          return <i key={i} className={cx(here.length < drawn.layers.length && 'gap')}>
            {here.map(([l]) => <img key={l} alt="" loading="lazy" draggable={false} src={tileUrl(drawn.layers[l]!, drawn.zoom, x, y)} />)}
          </i>
        })}
      </div>
    </div>
  )
}
