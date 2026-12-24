import { describe, expect, it } from 'vitest'
import { listMarker } from './lists'

describe('listMarker', () => {
  it.each([
    ['- milk', { marker: '- ', next: '- ', shown: '•' }],
    ['- ', { marker: '- ', next: '- ', shown: '•' }],
    ['1. eggs', { marker: '1. ', next: '2. ', shown: '1.' }],
    ['9. ', { marker: '9. ', next: '10. ', shown: '9.' }],
    ['007. bond', { marker: '007. ', next: '8. ', shown: '007.' }],
  ])('%j is a list item', (line, expected) => {
    expect(listMarker(line)).toEqual(expected)
  })

  it.each(['milk', '-milk', '1.eggs', ' - indented', '1) eggs', '-', '1.', 'a. eggs', ''])(
    '%j is not a list item',
    (line) => {
      expect(listMarker(line)).toBeNull()
    },
  )
})
