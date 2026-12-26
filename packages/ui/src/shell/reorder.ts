import { useRef, useState, type DragEvent } from 'react'

/**
 * A row or a column of things that are dragged into another order: each takes its props from here, and is dropped before or
 * after the one it is over, by which half of that one the pointer is in. `move` puts one before another, or last with none.
 */
export function useReorder(axis: 'x' | 'y', items: readonly string[], move: (item: string, before: string | undefined) => void) {
  // what is dragged, at once: a drop can come before the page is drawn again
  const dragged = useRef<string>(undefined)
  const [to, setTo] = useState<{ item: string; after: boolean }>()
  const half = (e: DragEvent<HTMLElement>): boolean => {
    const r = e.currentTarget.getBoundingClientRect()
    return axis === 'x' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2
  }
  const end = (): void => {
    dragged.current = undefined
    setTo(undefined)
  }
  return (item: string) => ({
    draggable: true,
    'data-drop': to?.item === item ? (to.after ? 'after' : 'before') : undefined,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      dragged.current = item
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', item)
    },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (dragged.current === undefined || dragged.current === item) return
      e.preventDefault()
      const after = half(e)
      if (to?.item !== item || to.after !== after) setTo({ item, after })
    },
    onDragLeave: () => { if (to?.item === item) setTo(undefined) },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault()
      const from = dragged.current
      if (from !== undefined && from !== item) move(from, half(e) ? items[items.indexOf(item) + 1] : item)
      end()
    },
    onDragEnd: end,
  })
}
