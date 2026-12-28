import { describe, expect, it } from 'vitest'
import { headingLevel, outlineLevel } from './headings'

describe('headingLevel', () => {
  it.each([
    ['# Shopping', 1],
    ['## Fruit', 2],
    ['### Apples', 3],
    ['#### Red', 4],
    ['##### Small', 5],
    ['###### Ripe', 6],
    ['# ', 1],
    ['## ', 2],
    ['# # odd', 1],
  ])('%j is a heading', (line, level) => {
    expect(headingLevel(line)).toBe(level)
  })

  it.each(['Shopping', '#shopping', '##', '####### Seven', ' # indented', 'see # 4', '- # milk', ''])(
    '%j is not a heading',
    (line) => {
      expect(headingLevel(line)).toBeNull()
    },
  )
})

describe('outlineLevel', () => {
  it('puts headings under the Title, no deeper than HTML goes', () => {
    expect(([1, 2, 3, 4, 5, 6] as const).map(outlineLevel)).toEqual([2, 3, 4, 5, 6, 6])
  })
})
