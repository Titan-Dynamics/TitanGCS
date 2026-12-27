import { useEffect, useRef } from 'react'
import { create } from 'zustand'

/** What a screen has on the Touch Bar of a MacBook Pro while it is the one in sight. */
export interface TouchBarButton { id: string; label: string; /** as the same button of the screen */ enabled?: boolean; tone?: 'go' | 'danger'; run(): void }
type Shown = Omit<TouchBarButton, 'run'>
export const useTouchBar = create<{ buttons: readonly Shown[] }>(() => ({ buttons: [] }))
let run: ((id: string) => void) | undefined

/** Has these on it while the component is shown: a screen that was left has its effects stopped (Shell.tsx). */
export function useTouchBarButtons(buttons: readonly TouchBarButton[]): void {
  const latest = useRef(buttons)
  useEffect(() => {
    latest.current = buttons
  })
  const text = JSON.stringify(buttons)
  useEffect(() => {
    const shown = JSON.parse(text) as Shown[]
    const mine = (id: string) => latest.current.find((b) => b.id === id && b.enabled !== false)?.run()
    run = mine
    useTouchBar.setState({ buttons: shown })
    return () => {
      // the next screen's can be there already
      if (run !== mine) return
      run = undefined
      useTouchBar.setState({ buttons: [] })
    }
  }, [text])
}
/** One that is gone since it was shown does nothing. */
export const touchBarButton = (id: string): void => run?.(id)
