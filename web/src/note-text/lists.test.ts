import { describe, expect, it } from 'vitest'
import { listMarker } from './lists'

describe('listMarker', () => {
  it.each([
    ['- milk', { marker: '- ', next: '- ', shown: '•', kind: 'bullet', checked: false }],
    ['- ', { marker: '- ', next: '- ', shown: '•', kind: 'bullet', checked: false }],
    ['- [] milk', { marker: '- ', next: '- ', shown: '•', kind: 'bullet', checked: false }],
    ['- [ ]milk', { marker: '- ', next: '- ', shown: '•', kind: 'bullet', checked: false }],
    ['1. eggs', { marker: '1. ', next: '2. ', shown: '1.', kind: 'number', checked: false }],
    ['1. [ ] eggs', { marker: '1. ', next: '2. ', shown: '1.', kind: 'number', checked: false }],
    ['9. ', { marker: '9. ', next: '10. ', shown: '9.', kind: 'number', checked: false }],
    ['007. bond', { marker: '007. ', next: '8. ', shown: '007.', kind: 'number', checked: false }],
    ['- [ ] milk', { marker: '- [ ] ', next: '- [ ] ', shown: '', kind: 'checkbox', checked: false }],
    ['- [ ] ', { marker: '- [ ] ', next: '- [ ] ', shown: '', kind: 'checkbox', checked: false }],
    ['- [x] milk', { marker: '- [x] ', next: '- [ ] ', shown: '', kind: 'checkbox', checked: true }],
    ['- [X] milk', { marker: '- [X] ', next: '- [ ] ', shown: '', kind: 'checkbox', checked: true }],
  ])('%j is a list item', (line, expected) => {
    expect(listMarker(line)).toEqual(expected)
  })

  it.each(['milk', '-milk', '1.eggs', ' - indented', '1) eggs', '-', '1.', 'a. eggs', '[ ] milk', ''])(
    '%j is not a list item',
    (line) => {
      expect(listMarker(line)).toBeNull()
    },
  )
})
