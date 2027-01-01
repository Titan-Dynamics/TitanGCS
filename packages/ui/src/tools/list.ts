import { toolGroups, type AppWindow, type ToolGroup } from '../windows/registry.ts'

export interface ToolRow { id: string; title: string; text: string; press: string; danger: boolean; needsVehicle: boolean; window: AppWindow }
/** The windows that are tools, by group; a row is found by every word in its group, name, description and button. TP temp.Layout.cs. */
export function toolList(windows: readonly AppWindow[], search: string): { groups: { group: ToolGroup; rows: ToolRow[] }[]; shown: number; all: number } {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const tools = windows.filter((w) => w.tool)
  const groups = toolGroups.map((group) => ({
    group,
    rows: tools.filter((w) => w.tool!.group === group).map((w): ToolRow => ({
      id: w.id, title: w.title, text: w.tool!.text, press: w.tool!.press ?? 'Open', danger: w.tool!.danger ?? false, needsVehicle: w.needsVehicle ?? false, window: w,
    })).filter((r) => {
      const text = [group, r.title, r.text, r.press, r.window.keywords].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    }),
  })).filter((g) => g.rows.length > 0)
  return { groups, shown: groups.reduce((n, g) => n + g.rows.length, 0), all: tools.length }
}
/** The groups side by side in at most `count` columns as level as can be, in their order down each. */
export function inColumns<T extends { rows: readonly unknown[] }>(groups: readonly T[], count: number): T[][] {
  const columns = Array.from({ length: count }, () => ({ high: 0, has: [] as T[] })), at = (g: T) => groups.indexOf(g)
  // the longest first, each to the column that is the shortest
  for (const g of [...groups].sort((a, b) => b.rows.length - a.rows.length)) {
    const to = columns.reduce((low, c) => (c.high < low.high ? c : low))
    to.has.push(g)
    // a box's title and edges are about as high as two of its rows
    to.high += g.rows.length + 2
  }
  return columns.filter((c) => c.has.length > 0).map((c) => c.has.sort((a, b) => at(a) - at(b))).sort((a, b) => at(a[0]!) - at(b[0]!))
}
