import { describe, expect, it } from 'vitest'
import { fitted } from '../src/plugins/parts.tsx'

// a font where every character is 10 pixels wide
const ctx = { measureText: (text: string) => ({ width: text.length * 10 }) as TextMetrics }

describe('a plugin\'s line on the HUD', () => {
  it('is kept whole where it fits', () => {
    expect(fitted(ctx, 'AGENT CLIMB', 200)).toBe('AGENT CLIMB')
  })
  it('is cut short with an ellipsis where it does not, so it stays clear of the middle of the HUD', () => {
    const text = fitted(ctx, 'AGENT CLIMB TO 100 M, KEEPING THE ORBIT CENTER (93 M FROM HERE): 39 M TO GO', 200)
    expect(text.endsWith('…')).toBe(true)
    expect(ctx.measureText(text).width).toBeLessThanOrEqual(200)
    expect(text).toBe('AGENT CLIMB TO 100…')
  })
})
