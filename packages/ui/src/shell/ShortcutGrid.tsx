import './ShortcutGrid.css'
import { Fragment } from 'react'
import { keysText, shortcutList } from './shortcut-list.ts'

/** By where they work, in the list's order. Keys that do the same there share a line: Delete / Backspace. */
const places = new Map<string, Map<string, string[]>>()
for (const { where, keys, text } of shortcutList) {
  const lines = places.get(where) ?? new Map<string, string[]>()
  places.set(where, lines.set(text, [...(lines.get(text) ?? []), keys]))
}

/** Each key as it is on the keyboard: Ctrl + Shift + Z, and Ctrl + 1 – 0. */
const Keys = ({ keys }: { keys: string }) => (
  <span className="nw">
    {keys.split('+').map((part, i) => (
      <Fragment key={part}>
        {i > 0 && <i>+</i>}
        {part.split(' to ').map((key, n) => <Fragment key={key}>{n > 0 && <i>–</i>}<kbd className="kbd" translate="no">{keysText(key)}</kbd></Fragment>)}
      </Fragment>
    ))}
  </span>
)

export const ShortcutGrid = () => (
  <div className="shortcuts">
    {[...places].map(([where, lines]) => (
      <section key={where} aria-label={where}>
        <h3 className="cap">{where}</h3>
        <dl>
          {[...lines].map(([text, all]) => (
            <div key={text}>
              <dt>{all.map((keys, i) => <Fragment key={keys}>{i > 0 && <i>/</i>}<Keys keys={keys} /></Fragment>)}</dt>
              <dd className="t2">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </div>
)
