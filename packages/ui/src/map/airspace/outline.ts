type Point = readonly [number, number]
/**
 * The closed lines round what is there of a picture of `size` by `size`, `at` 0 to 1: through where it is a half, between the
 * middles of its pixels (marching squares). What is there is at their right, so that a hole goes round the other way.
 */
export function outlines(at: (x: number, y: number) => number, size: number): Point[][] {
  const next = new Map<string, { to: string; point: Point }>()
  const between = (x1: number, y1: number, x2: number, y2: number): Point => {
    const a = at(x1, y1), b = at(x2, y2), t = (0.5 - a) / (b - a)
    return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]
  }
  for (let y = -1; y < size; y++) for (let x = -1; x < size; x++) {
    // the square's corners clockwise from the top left, and for each of its sides, from that corner to the next, where the line crosses it
    const corners: readonly Point[] = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]], is = corners.map(([a, b]) => at(a, b) > 0.5)
    const sides = [`h${x},${y}`, `v${x + 1},${y}`, `h${x},${y + 1}`, `v${x},${y}`]
    for (let i = 0; i < 4; i++) {
      // from the side where it is entered, going round clockwise, back to the one before it where it was left
      if (is[i] || !is[(i + 1) % 4]) continue
      let out = (i + 1) % 4
      while (is[(out + 1) % 4]) out = (out + 1) % 4
      const [a, b] = [corners[out]!, corners[(out + 1) % 4]!]
      // always from the same end of the side, so that the square beside this one has the very same point
      next.set(sides[out]!, { to: sides[i]!, point: out < 2 ? between(...a, ...b) : between(...b, ...a) })
    }
  }
  const lines: Point[][] = []
  while (next.size) {
    const line: Point[] = []
    for (let key = next.keys().next().value; key !== undefined && next.has(key);) {
      const { to, point } = next.get(key)!
      line.push(point)
      next.delete(key)
      key = to
    }
    lines.push(line)
  }
  return lines
}
