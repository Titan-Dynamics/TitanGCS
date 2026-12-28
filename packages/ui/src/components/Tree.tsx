import './Tree.css'
import { t } from '@tgcs/i18n'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { useGlide } from '../theme/motion.ts'
import { cx } from './cx.ts'
import { Field } from './Field.tsx'
import { Fold } from './Fold.tsx'

export interface TreeNode {
  id: string
  label: string
  children?: TreeNode[]
  /** cannot be opened now: not connected */
  disabled?: boolean
  /** greyed, yet it can be opened: why it is, as its tip */
  dim?: string | undefined
  /** at the right: a count */
  end?: ReactNode
  /** other words the search finds it by */
  words?: string | undefined
}
export interface TreeProps {
  nodes: readonly TreeNode[]
  selected?: string | undefined
  onSelect(id: string): void
  label: string
  /** groups that start open; the one with the selected line is always open. Where `open` is given, that says. */
  defaultOpen?: readonly string[]
  /** whether a group is open, where the caller keeps it (a setting); the tree keeps its own unless this is given */
  open?: ((id: string) => boolean) | undefined
  /** a press opened or closed a group */
  onOpen?: ((id: string, open: boolean) => void) | undefined
  /** a list of pages with no groups (CONFIG), a little roomier */
  flat?: boolean
  /** a group can be picked too: its arrow is what opens it */
  pickGroups?: boolean
  /**
   * A list of pages: a <nav> of buttons, the selected one the current page, each group's lines in a Fold that opens and closes.
   * A tree otherwise, its lines one after another: one stop for Tab, then the arrows.
   */
  nav?: boolean
  /**
   * A field over it, named this, that finds lines by their words and their group's, whether the group is open or not. What is found
   * is listed in place of the groups, under each group's name, those that can be used first; Enter opens the first, Escape empties it.
   */
  search?: string | undefined
  className?: string
  style?: CSSProperties
}
interface Line { node: TreeNode; level: number; parent?: TreeNode | undefined }

/** Whether a line is found by the words searched for, which are in lower case: its label, its group's, both also as they are shown, and its own words. */
export const treeMatches = (node: TreeNode, parent: TreeNode | undefined, words: string): boolean =>
  `${node.label} ${t(node.label)} ${parent?.label ?? ''} ${t(parent?.label ?? '')} ${node.words ?? ''}`.toLowerCase().includes(words)

/** The page list of SETUP and CONFIG, and any other tree. */
export function Tree({ nodes, selected, onSelect, label, defaultOpen = [], open, onOpen, flat, pickGroups, nav, search, className, style }: TreeProps) {
  const holds = (n: TreeNode): boolean => n.id === selected || (n.children?.some(holds) ?? false)
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const isOpen = (n: TreeNode) => (open ? open(n.id) : toggled.get(n.id) ?? (defaultOpen.includes(n.id) || holds(n)))
  const toggle = (n: TreeNode, to: boolean) => {
    if (!open) setToggled(new Map(toggled).set(n.id, to))
    onOpen?.(n.id, to)
  }
  const box = useRef<HTMLDivElement>(null)
  useGlide(box, '.tr.on', [{ of: '::before' }, { of: '::after' }])
  const [find, setFind] = useState('')

  // every line there is, and those in sight: in open groups, or found
  const all: Line[] = [], lines: Line[] = []
  const walk = (list: readonly TreeNode[], level: number, parent: TreeNode | undefined, shown: boolean) => {
    for (const node of list) {
      all.push({ node, level, parent })
      if (shown) lines.push({ node, level, parent })
      if (node.children) walk(node.children, level + 1, node, shown && isOpen(node))
    }
  }
  walk(nodes, 1, undefined, true)
  const sought = find.trim().toLowerCase()
  const usable = (n: TreeNode) => !n.disabled && n.dim === undefined
  const found = sought ? all.filter((l) => (!l.node.children || pickGroups) && treeMatches(l.node, l.parent, sought)).sort((a, b) => Number(usable(b.node)) - Number(usable(a.node))) : []
  const reached = sought ? found : lines
  const entry = reached.find((l) => l.node.id === selected) ?? reached[0]

  const press = (n: TreeNode) => {
    if (n.disabled) return
    if (n.children && !pickGroups) toggle(n, !isOpen(n))
    else {
      onSelect(n.id)
      setFind('')
    }
  }
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const id = (e.target as HTMLElement).closest('[role=treeitem]')?.getAttribute('data-id')
    const now = reached.findIndex((l) => l.node.id === id)
    const line = reached[now]
    if (!line) return
    const go = (i: number) => {
      const to = reached[Math.max(0, Math.min(reached.length - 1, i))]
      if (to) e.currentTarget.querySelector<HTMLElement>(`[data-id="${CSS.escape(to.node.id)}"]`)?.focus()
    }
    if (e.key === 'ArrowDown') go(now + 1)
    else if (e.key === 'ArrowUp') go(now - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(reached.length - 1)
    else if (e.key === 'Enter' || e.key === ' ') press(line.node)
    else if (e.key === 'ArrowRight' && line.node.children && !sought) {
      if (isOpen(line.node)) go(now + 1)
      else toggle(line.node, true)
    } else if (e.key === 'ArrowLeft' && !sought) {
      if (line.node.children && isOpen(line.node)) toggle(line.node, false)
      else if (line.parent) go(reached.findIndex((l) => l.node === line.parent))
    } else return
    e.preventDefault()
  }

  const item = ({ node, level }: Line) => {
    const group = node.children !== undefined, on = node.id === selected
    const look = {
      className: cx('tr', level === 1 && 'h', on && 'on', (node.disabled || node.dim !== undefined) && 'dis', node.dim !== undefined && 'dim'),
      style: level > 2 ? { paddingLeft: 22 + (level - 2) * 14 } : undefined,
      'aria-expanded': group && !sought ? isOpen(node) : undefined,
      'data-tip': node.dim,
      onClick: () => press(node),
    }
    const inner = <>
      <span className="el">{node.label}</span>
      {node.end !== undefined && <span className="end n">{node.end}</span>}
      {group && !sought && (pickGroups ? (
        <span className="fold" aria-hidden="true" onClick={(e) => {
          e.stopPropagation()
          toggle(node, !isOpen(node))
        }}><Icon name="right" size={14} /></span>
      ) : <Icon name="right" size={14} />)}
    </>
    return nav
      ? <button key={node.id} type="button" {...look} aria-current={on ? 'page' : undefined} aria-disabled={node.disabled || undefined}>{inner}</button>
      : <div key={node.id} role="treeitem" {...look} data-id={node.id} aria-level={level} aria-selected={on} aria-disabled={node.disabled} tabIndex={entry?.node === node ? 0 : -1}>{inner}</div>
  }
  const branch = (list: readonly TreeNode[], level: number, parent?: TreeNode): ReactNode[] => list.map((node) => node.children ? (
    <div key={node.id} className="tgrp" role={nav ? undefined : 'none'}>
      {item({ node, level, parent })}
      <Fold open={isOpen(node)}>{branch(node.children, level + 1, node)}</Fold>
    </div>
  ) : item({ node, level, parent }))
  const results = <>
    {[...new Set(found.map((l) => l.parent))].map((p) => (
      <div key={p?.id ?? ''} className="tgrp" role={nav ? undefined : 'none'}>
        {p && <div className="cap" aria-hidden={nav ? undefined : true}>{p.label}</div>}
        {found.filter((l) => l.parent === p).map(item)}
      </div>
    ))}
    {found.length === 0 && <div className="cap">Nothing found</div>}
  </>
  const body = sought ? results : nav ? branch(nodes, 1) : lines.map(item)
  const field = search !== undefined && (
    <Field
      icon="search" small clearable value={find} onChange={setFind} placeholder="Search..." aria-label={search}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && found[0]) press(found[0].node)
        else if (e.key === 'Escape' && find) setFind('')
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
  const classes = cx('tree', flat && 'plain', className)
  if (nav) return <nav ref={box} className={classes} aria-label={label} style={style}>{field}{body}</nav>
  if (!field) return <div ref={box} className={classes} role="tree" aria-label={label} onKeyDown={keys} style={style}>{body}</div>
  return (
    <div ref={box} className={classes} style={style}>
      {field}
      <div className="tlist" role="tree" aria-label={label} onKeyDown={keys}>{body}</div>
    </div>
  )
}
