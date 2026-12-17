import { expect, test } from 'claude-code/testing'

import { layoutColumns, linesOf, multiLine, wideCount } from '../hooks/table'

test('여러 줄 칸: 줄 나누기와 그림 문자 수는 줄마다 센 최대값', async () => {
  expect(linesOf({ text: 'a' })).toEqual([[{ text: 'a' }]])
  expect(linesOf({ parts: [{ text: 'a' }, { text: 'b' }] })).toEqual([[{ text: 'a' }, { text: 'b' }]])
  expect(linesOf({ lines: [[{ text: 'a' }], [{ text: 'b' }]] }).length).toBe(2)
  expect(multiLine([[{ text: 'a' }]])).toEqual({ parts: [{ text: 'a' }] })
  expect(multiLine([[{ text: 'a' }], [{ text: 'b' }]])).toEqual({ lines: [[{ text: 'a' }], [{ text: 'b' }]] })
  // 첫 줄: ✅ + 👥 = 2, 둘째 줄: ✅ = 1 → 2
  expect(wideCount([{ lines: [[{ text: '✅' }], [{ text: '✅' }]] }, { text: '👥 1/2' }])).toBe(2)
  expect(wideCount([{ lines: [[{ text: 'a' }], [{ text: '✅ ✅ ✅' }]] }, { text: '👥' }])).toBe(3)
  expect(layoutColumns([{ title: 'a', width: 10 }], 30).widths).toEqual([30])
})
