import { desktop } from '../stores/clients.ts'
import { toast } from './toasts.ts'

/**
 * Puts text on the clipboard: the system's in the app, the page's in a browser (apps/web's desktop.ts, which falls back to the
 * old way of copying where the page may not use the clipboard). `note`: a toast once it is there, "Copied"; a second copy
 * replaces it. A failure is logged.
 */
export function toClipboard(text: string, note?: string): void {
  desktop.call('clipboard.write', { text }).then(() => { if (note) toast({ key: 'copied', tone: 'success', title: note }) }, (e: unknown) => console.error('Copy', e))
}
