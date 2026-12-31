import { useRef, useState } from 'react'

/**
 * useState for what is set far more often than it changes, as with every frame of a map that goes with a vehicle. React keeps each
 * update that it is given, one to the same value too, until the component is drawn again, and that may be never.
 * `same` is taken as it was first given.
 */
export function useSteady<T>(first: () => T, same: (was: T, now: T) => boolean = Object.is): readonly [T, (now: T) => void] {
  const [value, setValue] = useState(first)
  const last = useRef(value)
  const [set] = useState(() => (now: T) => {
    if (same(last.current, now)) return
    last.current = now
    setValue(() => now)
  })
  return [value, set]
}
