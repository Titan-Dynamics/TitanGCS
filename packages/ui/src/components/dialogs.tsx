import { create } from 'zustand'
import type { ReactNode } from 'react'
import { ConfirmDialog, MessageDialog, PromptDialog, type PromptDialogProps } from './Dialog.tsx'
import { desktop } from '../stores/clients.ts'
import { toClipboard } from './clipboard.ts'
import { Failsafe } from './Failsafe.tsx'
import { toastError } from './toasts.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'

interface Open { id: number; render(): ReactNode }
const useOpen = create<{ list: Open[] }>(() => ({ list: [] }))
let next = 1

const close = (id: number): void => useOpen.setState((s) => ({ list: s.list.filter((o) => o.id !== id) }))
export function ask<T>(render: (done: (answer: T) => void) => ReactNode): Promise<T> {
  return new Promise((resolve) => {
    const id = next++
    const done = (answer: T) => {
      close(id)
      resolve(answer)
    }
    useOpen.setState((s) => ({ list: [...s.list, { id, render: () => render(done) }] }))
  })
}

export interface ConfirmOptions {
  title: string
  text: string
  action: string
  cancel?: string
  danger?: boolean
  /** shows "Show me again" and remembers the answer under TP's key, `SHOWAGAIN_<tag>` (Common.MessageShowAgain) */
  showAgain?: string
}
const againKey = (tag: string): string => `SHOWAGAIN_${tag.replace(/[ +\-.]/g, '_')}`
/** Whether a question with this `showAgain` is still asked: not once "Show me again" was unticked. */
export const isAsked = (tag: string): boolean => readSetting(againKey(tag), true)
/** A question in a window. False when it is cancelled or closed. */
export async function confirm({ showAgain, ...options }: ConfirmOptions): Promise<boolean> {
  const key = showAgain && againKey(showAgain)
  if (showAgain && !isAsked(showAgain)) return true
  return ask<boolean>((done) => (
    <ConfirmDialog
      {...options} copy={toClipboard} askAgain={key !== undefined}
      onAnswer={(yes, again) => {
        if (key && yes && !again) writeSetting(key, false)
        done(yes)
      }}
    />
  ))
}
/** Asks for one line of text. Null when it is cancelled. */
export const prompt = (options: Omit<PromptDialogProps, 'onAnswer'>): Promise<string | null> => ask((done) => <PromptDialog {...options} onAnswer={done} />)
export const showMessage = (title: string, text: string): Promise<void> => ask<void>((done) => <MessageDialog title={title} text={text} onClose={() => done()} copy={toClipboard} />)

/** An error in a window, with a Copy button that adds the build's version, as TP's has. */
export async function showError(title: string, error: unknown): Promise<void> {
  const text = error instanceof Error ? error.message : String(error)
  console.error(title, error)
  const version = await desktop.call('app.info', {}).then((i) => `TitanGCS ${i.version}, ${i.platform}`, () => '')
  await ask<void>((done) => <MessageDialog title={title} text={text} onClose={() => done()} copy={toClipboard} copyText={[title, text, version].filter(Boolean).join('\n')} />)
}

/** Rendered once, by the app. One that fails is closed, with why: nothing was answered, and nothing is done. */
export function DialogHost() {
  const list = useOpen((s) => s.list)
  return list.map((o) => (
    <Failsafe key={o.id} onFail={(e) => {
      close(o.id)
      toastError('This window stopped working', e)
    }}><div><Drawn render={o.render} /></div></Failsafe>
  ))
}
const Drawn = ({ render }: Pick<Open, 'render'>) => render()
