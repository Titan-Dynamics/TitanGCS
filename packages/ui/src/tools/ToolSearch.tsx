import { useEffect } from 'react'
import { create } from 'zustand'
import { Field } from '../components/index.ts'
import { isFinger } from '../stores/form.ts'
import { appWindows } from '../windows/registry.ts'
import { closeWindow } from '../windows/WindowHost.tsx'
import { toolList } from './list.ts'
import { focusSearch, SEARCH_ID } from './open.ts'

/** What the tools are searched by, while they are open. */
export const useToolSearch = create<{ search: string }>(() => ({ search: '' }))
const setSearch = (search: string) => useToolSearch.setState({ search })

/** The search of the tools, beside the window's title, or over them where they are a page. */
export default function ToolSearch() {
  const search = useToolSearch((s) => s.search), { shown, all } = toolList(appWindows, search)
  // it comes after the dialog has looked for what to focus
  useEffect(() => { if (!isFinger()) focusSearch() }, [])
  return (
    <div className="tools-search fx g12">
      <Field
        id={SEARCH_ID} icon="search" clearable value={search} onChange={setSearch} placeholder="Search tools" aria-label="Search tools" width={320}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          e.stopPropagation()
          // the first press clears the search, the next closes the window
          if (search) setSearch('')
          else closeWindow('tools')
        }}
      />
      <span className="s12 t3 nw" role="status">{search.trim() ? `${shown} of ${all}` : `${all} tools`}</span>
    </div>
  )
}
