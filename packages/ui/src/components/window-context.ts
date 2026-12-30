import { createContext } from 'react'

/** What a window of the page that is not modal can ask of what holds it (windows/WindowHost.tsx); none where there is no bar to go to. */
export const InWindow = createContext<{ minimize(): void; /** what the bar calls it */ named(title: string): void } | undefined>(undefined)
