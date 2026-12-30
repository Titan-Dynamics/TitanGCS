import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { clamp } from '@tgcs/core/util/math.ts'
import { cx } from '../components/cx.ts'
import { useContextMenu } from '../components/Menu.tsx'
import { Icon } from '../theme/Icon.tsx'
import { slideFrom, useFlip } from '../theme/motion.ts'
import { moved, placeAt } from '../windows/bar.ts'
import { closeWindow, placeWindow, pressWindow, useBar, useShown } from '../windows/WindowHost.tsx'

/** between two of them; near an end of the list, one that is dragged scrolls it; a press that moves less is no drag */
const GAP = 4, EDGE = 22, SLOP = 4

/**
 * The windows that were minimized, under the screens of the bar at the left, each until it is closed, and marked as the screen is
 * while it is seen. One is dragged to another place among them, and the
 * others make room as it goes. Those there is no room for are scrolled to: the list fades at an end that has more (Shell.css).
 */
export function Minimized() {
  const windows = useBar(), open = useShown()
  const list = useRef<HTMLDivElement>(null), held = useRef<HTMLElement>(null), dragged = useRef(false)
  const [drag, setDrag] = useState<{ id: string; to: number; by: number; pitch: number; across: boolean }>()
  const from = drag ? windows.findIndex((w) => w.id === drag.id) : -1
  const shown = drag && from >= 0 ? moved(windows, from, drag.to) : windows
  const asked = useRef('')
  const menu = useContextMenu(() => [{ label: 'Close window', icon: 'x', onSelect: () => closeWindow(asked.current) }], 'Window')
  useFlip(list)
  // it is where the mouse has it, and does not slide to its place as the others do
  useLayoutEffect(() => { if (drag) for (const a of held.current?.getAnimations() ?? []) a.cancel() }, [drag])

  const grab = (e: PointerEvent<HTMLElement>, id: string) => {
    const box = list.current, item = e.currentTarget, first = windows.findIndex((w) => w.id === id), count = windows.length
    if (!box || e.button !== 0) return
    // along the window's foot where it is narrow
    const across = getComputedStyle(box).flexDirection === 'row', pitch = (across ? item.offsetWidth : item.offsetHeight) + GAP
    const along = (m: { clientX: number; clientY: number }) => (across ? m.clientX : m.clientY)
    const start = along(e) + (across ? box.scrollLeft : box.scrollTop)
    let at = along(e), frame = 0, to = first
    const put = () => {
      const by = clamp(at + (across ? box.scrollLeft : box.scrollTop) - start, -first * pitch, (count - 1 - first) * pitch)
      to = placeAt(first, by, pitch, count)
      setDrag({ id, to, by, pitch, across })
    }
    const follow = () => {
      const r = box.getBoundingClientRect(), near = at - (across ? r.left : r.top), far = (across ? r.right : r.bottom) - at
      const step = near < EDGE ? -(EDGE - near) / 3 : far < EDGE ? (EDGE - far) / 3 : 0
      if (step) {
        box.scrollBy(across ? { left: clamp(step, -9, 9) } : { top: clamp(step, -9, 9) })
        put()
      }
      frame = requestAnimationFrame(follow)
    }
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== e.pointerId || (!dragged.current && Math.abs(along(m) - along(e)) < SLOP)) return
      at = along(m)
      if (!dragged.current) {
        dragged.current = true
        held.current = item
        item.setPointerCapture(m.pointerId)
        frame = requestAnimationFrame(follow)
      }
      put()
    }
    const end = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (!dragged.current) return
      // the press that the drag ends with comes first
      setTimeout(() => { dragged.current = false })
      const was = item.getBoundingClientRect()
      flushSync(() => {
        if (m.type === 'pointerup') placeWindow(id, to)
        setDrag(undefined)
      })
      slideFrom(item, was)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  if (!windows.length) return null
  return (
    <div className="rl-windows">
      <div className="rl-list" role="group" aria-label="Minimized windows" ref={list}>
        {shown.map(({ id, title, icon }) => {
          const off = drag?.id === id ? drag.by - (drag.to - from) * drag.pitch : undefined
          return (
            <div key={id} className={cx('rl-window', off !== undefined && 'held')} data-flip={id} style={off === undefined ? undefined : { translate: drag?.across ? `${off}px 0` : `0 ${off}px` }}
              onPointerDown={(e) => grab(e, id)}
              // the end of a drag is no press
              onClickCapture={(e) => { if (dragged.current) e.stopPropagation() }}
              onContextMenu={(e) => {
                asked.current = id
                menu.onContextMenu(e)
              }}>
              <button type="button" className="rl sm rl-open" aria-pressed={open.has(id)} data-place={id} data-tip={title} aria-label={title} onClick={() => pressWindow(id)}><Icon name={icon} size={18} /><span className="el rl-name">{title}</span></button>
            </div>
          )
        })}
      </div>
      {menu.menu}
    </div>
  )
}
