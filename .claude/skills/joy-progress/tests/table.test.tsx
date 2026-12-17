import { expect, test } from 'claude-code/testing'

import { cellWidth, layoutColumns, linesOf, measureColumns, multiLine, wideCount } from '../hooks/table'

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

test('열 폭은 내용에 맞춘다: 긴 열은 넓게, 짧은 열은 좁게, 모자라면 넓은 열부터 줄이고 그래도 모자라면 숨긴다', async () => {
  expect(cellWidth('rms#1 👥 0/2')).toBe(12)
  const cols = [
    { title: '티켓', width: 11, min: 10 },
    { title: 'PR', width: 19, min: 10, drop: 2 },
    { title: '리뷰', width: 14, min: 9, drop: 3 },
    { title: 'Jira', width: 20, min: 14, drop: 1 },
  ]
  const rows = [[{ text: '▶ IBS-5115' }, { text: 'rms-front-mobile#1168 👥 0/2' }, { text: '💡 2' }, { text: '✅ 진행' }]]
  const m = measureColumns(cols, rows)
  // PR 은 고정 폭 19 보다 넓게(내용 28, 여유 칸 없음), 리뷰·Jira 는 내용 폭으로 좁게
  expect(m.map(c => c.width)).toEqual([11, 28, 4, 7])
  expect(m.map(c => c.min)).toEqual([10, 10, 4, 7])
  // 넉넉하면 짧은 열은 그대로, 남는 폭은 가장 넓은 열(PR)에
  const wide = layoutColumns(m, 120)
  expect(wide.widths[2]).toBe(4)
  expect(wide.widths[1]).toBeGreaterThan(28)
  // 모자라면 가장 넓은 열(PR)부터 줄인다
  const tight = layoutColumns(m, 55)
  expect(tight.shown).toEqual([0, 1, 2, 3])
  expect(tight.widths[1]).toBeLessThan(28)
  expect(tight.widths[2]).toBe(4)
  // 더 좁으면 drop 이 큰 열부터 숨긴다
  expect(layoutColumns(m, 35).shown).toEqual([0, 1, 3])
})
