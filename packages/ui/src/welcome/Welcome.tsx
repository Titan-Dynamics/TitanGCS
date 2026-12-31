/** By the maintainer: what a first start shows. The app's name and a word about it, the units beside both, and four pictures, two by two, each something to turn on, to choose or to try. */
import './welcome.css'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button, cx, Dialog, Icon, IconButton, Switch } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'
import { UnitSettings } from '../config/pages/planner/parts.tsx'
import { flyDemo } from '../sitl/DemoFlight.tsx'
import { useSetting } from '../stores/settings.ts'
import { chooseTheme, chosenTheme, themeKey, useThemes } from '../stores/themes.ts'
import { CLOUDS_DEFAULT, useCloudKind } from '../map/cloud-setting.ts'

const files = import.meta.glob<string>('./pictures/*.webp', { eager: true, query: '?url', import: 'default' })
const picture = (name: string): string | undefined => files[`./pictures/${name}.webp`]

/** What stands on the foot of a tile's picture: its name with a line about it, and what it has. */
function Caption({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <div className="wcap"><span className="col grow"><span className="el">{title}</span><span className="wtext">{text}</span></span>{children}</div>
}
/**
 * A picture, three by two as its file is, with its caption: a press anywhere on it is one on what that has. `on`: it is lit.
 * Under the pointer it shows its second picture, the file with a 2 after its name, where it has one.
 */
function Tile({ picture: name, title, text, on, onPress, children }: { picture: string; title: string; text: string; on?: boolean; onPress(): void; children: ReactNode }) {
  const second = picture(`${name}2`)
  return (
    <div className={cx('wtile', on && 'on')} onClick={onPress}>
      <img className="wpic" src={picture(name)} alt="" draggable={false} />
      {second && <img className="wpic wover" src={second} alt="" draggable={false} />}
      <Caption title={title} text={text}>{children}</Caption>
    </div>
  )
}
/** One that is on or off. */
function Toggle({ picture: name, title, text, on, onChange }: { picture: string; title: string; text: string; on: boolean; onChange(on: boolean): void }) {
  return <Tile picture={name} title={title} text={text} on={on} onPress={() => onChange(!on)}><Switch checked={on} label={title} /></Tile>
}

/** how far a cut leans, and the gap between two, in hundredths of the picture's width */
const LEAN = 5, GAP = 0.5
/** how many of the others' widths the cut under the pointer has: near half of the picture, of seven, and each of the others is still wide enough to be pressed */
const OPEN = 4.5
/** how thick the line round the chosen cut is, in px */
const LINE = 2.5
/** The part of the picture from `from` to `to` hundredths of its width, leaning; the first and the last reach past its corners. */
export function cut(from: number, to: number, first: boolean, last: boolean): string {
  const left = first ? -LEAN - 1 : from + GAP / 2, right = last ? 100 + LEAN + 1 : to - GAP / 2
  return `polygon(${left + LEAN}% 0,${right + LEAN}% 0,${right - LEAN}% 100%,${left - LEAN}% 100%)`
}
/** A line round that part, within it: the part, less the same drawn smaller. The first and the last have it along the picture's side. */
export function ring(from: number, to: number, first: boolean, last: boolean): string {
  const left = from + GAP / 2, right = to - GAP / 2
  const corners = (by: number): string[] => {
    const x = (at: number, lean: number, edge: boolean, to: 0 | 100, sign: 1 | -1) => `calc(${edge ? to : at + lean}% ${sign > 0 ? '+' : '-'} ${by}px)`
    return [`${x(left, LEAN, first, 0, 1)} ${by}px`, `${x(right, LEAN, last, 100, -1)} ${by}px`, `${x(right, -LEAN, last, 100, -1)} calc(100% - ${by}px)`, `${x(left, -LEAN, first, 0, 1)} calc(100% - ${by}px)`]
  }
  const outer = corners(0), inner = corners(LINE)
  return `polygon(evenodd,${[...outer, outer[0], ...inner, inner[0]].join(',')})`
}
/**
 * The themes that have a picture, side by side as leaning cuts of one picture, each of its own and all as wide: a press on one
 * chooses it, and the chosen one has a line round it in the accent. The one under the pointer opens a little.
 */
function ThemeTile() {
  const { list } = useThemes()
  const [setting] = useSetting(themeKey, '')
  const [over, setOver] = useState<string>()
  const box = useRef<HTMLDivElement>(null)
  // Until the pointer is beside the picture, and not until the browser says that it left: it says so of one that rests there too,
  // while the colors of a theme that was chosen spread over the page (theme/motion.ts spread)
  const open = over !== undefined
  useEffect(() => {
    if (!open) return
    const move = (e: PointerEvent) => {
      const r = box.current?.getBoundingClientRect()
      if (!r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) setOver(undefined)
    }
    const kinds = ['pointermove', 'pointerout'] as const
    for (const k of kinds) window.addEventListener(k, move)
    return () => { for (const k of kinds) window.removeEventListener(k, move) }
  }, [open])
  const shown = list.filter((t) => !t.problem && picture(`theme-${t.id}`)), chosen = chosenTheme(setting, list)
  const wide = shown.map((t) => (t.id === over ? OPEN : 1)), all = wide.reduce((a, b) => a + b, 0)
  let at = 0
  const cuts = shown.map((t, i) => ({ t, from: (at / all) * 100, to: ((at += wide[i]!) / all) * 100, first: i === 0, last: i === shown.length - 1 }))
  const mine = cuts.find((c) => c.t.id === chosen)
  // the arrows move the choice, as among radio buttons
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    const next = d && shown[(shown.findIndex((t) => t.id === chosen) + d + shown.length) % shown.length]
    if (!next) return
    e.preventDefault()
    chooseTheme(next.id)
    e.currentTarget.querySelectorAll<HTMLElement>('button')[shown.indexOf(next)]?.focus()
  }
  return (
    <div className="wtile">
      <div className="wpic wcuts" role="radiogroup" aria-label="Theme" ref={box} onKeyDown={keys}>
        {cuts.map(({ t, from, to, first, last }) => (
          <button key={t.id} type="button" role="radio" translate="no" aria-checked={t === mine?.t} aria-label={t.name} tabIndex={t === mine?.t || (first && !mine) ? 0 : -1}
            style={{ backgroundImage: `url(${picture(`theme-${t.id}`)})`, clipPath: cut(from, to, first, last) }}
            onPointerEnter={() => setOver(t.id)} onFocus={() => setOver(t.id)} onBlur={() => setOver(undefined)} onClick={() => chooseTheme(t.id)} />
        ))}
      </div>
      <Caption title="Theme" text="Dress it up the way you like"><span className="wname" translate="no">{list.find((t) => t.id === (over ?? chosen))?.name}</span></Caption>
      {mine && <i className="wring" style={{ clipPath: ring(mine.from, mine.to, mine.first, mine.last) }} />}
    </div>
  )
}

/** `onAnswer`: true for the demo flight. It has no title line: its corner has the button that closes it, and a press beside it does too. */
export function Welcome({ onAnswer }: { onAnswer(demo: boolean): void }) {
  const [traffic, setTraffic] = useSetting('enableadsb', false)
  const [wind, setWind] = useSetting('Weather_Wind', false), [clouds, setClouds] = useCloudKind(), [rain, setRain] = useSetting('Weather_Rain', false)
  return (
    <Dialog title="Welcome to TitanGCS" width={836} bare dismiss onClose={() => onAnswer(false)}>
      <IconButton icon="x" label="Close" className="wx" onClick={() => onAnswer(false)} />
      <div className="wtop">
        <div className="col g12">
          <header className="whead">
            <Icon name="td-mark" size={48} />
            <div className="col"><h1 translate="no">TitanGCS</h1><span className="wsub">One GCS to rule them all</span></div>
          </header>
          <p className="wsay">Welcome to TitanGCS, a modern GCS for MAVLink vehicles featuring unmatched functionality, situational-awareness and immersion. Customize it below.</p>
        </div>
        <div className="wunits"><UnitSettings width={104} /></div>
      </div>
      <div className="wgrid">
        <Toggle picture="adsb" title="ADS-B traffic" text="Live air traffic from adsb.fi" on={traffic} onChange={setTraffic} />
        <Toggle picture="weather" title="Weather" text="Live wind, cloud cover, and rain" on={wind || clouds === 'Realtime' || rain} onChange={(on) => { setWind(on); setClouds(on ? 'Realtime' : CLOUDS_DEFAULT); setRain(on) }} />
        <ThemeTile />
        <Tile picture="sitl" title="Simulate" text="Hyper-realistic synthetic video feed on SITL" onPress={() => onAnswer(true)}><Button size="small" variant="primary">Try demo</Button></Tile>
      </div>
    </Dialog>
  )
}
/** Shows it; the demo flight goes on by itself where it was asked for. */
export async function welcome(): Promise<void> {
  if (await ask<boolean>((done) => <Welcome onAnswer={done} />)) void flyDemo()
}
