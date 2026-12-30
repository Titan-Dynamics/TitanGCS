import { create } from 'zustand'
import type { WebTool } from '@tgcs/core/api/webview.ts'
import { showWindow } from '../windows/WindowHost.tsx'

/** The guide beside the list in Help: none until one is chosen, so nothing is loaded that nobody asked for. It stays while the app is open. */
export const useGuide = create<{ tool?: WebTool }>(() => ({}))
/** Opens Help at a guide. */
export function showGuide(tool: WebTool): void {
  useGuide.setState({ tool })
  showWindow('help')
}
