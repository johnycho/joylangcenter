import { expect, test } from 'claude-code/testing'

import { cellWidth, fitBoxWidth, groupRules, layoutColumns, linesOf, measureColumns, multiLine, ruleText, wideCount } from '../hooks/table'

test('여러 줄 칸: 줄 나누기와 그림 문자 수는 줄마다 센 최대값', async () => {
  expect(linesOf({ text: 'a' })).toEqual([[{ text: 'a' }]])
  expect(linesOf({ parts: [{ text: 'a' }, { text: 'b' }] })).toEqual([[{ text: 'a' }, { text: 'b' }]])
  expect(linesOf({ lines: [[{ text: 'a' }], [{ text: 'b' }]] }).length).toBe(2)
  expect(multiLine([[{ text: 'a' }]])).toEqual({ parts: [{ text: 'a' }] })
  expect(multiLine([[{ text: 'a' }], [{ text: 'b' }]])).toEqual({ lines: [[{ text: 'a' }], [{ text: 'b' }]] })
  // 첫 줄: ✅ + 👥 = 2, 둘째 줄: ✅ = 1 → 2
  expect(wideCount([{ lines: [[{ text: '✅' }], [{ text: '✅' }]] }, { text: '👥 1/2' }])).toBe(2)
  expect(wideCount([{ lines: [[{ text: 'a' }], [{ text: '✅ ✅ ✅' }]] }, { text: '👥' }])).toBe(3)
  expect(layoutColumns([{ title: 'a', width: 10 }], 30).widths).toEqual([10])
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
  // 넉넉하면 모든 열이 내용 폭 그대로(남는 폭을 열에 주지 않는다)
  const wide = layoutColumns(m, 120)
  expect(wide.widths).toEqual([11, 28, 4, 7])
  expect(wide.gap).toBe(1)
  // 모자라면 가장 넓은 열(PR)부터 줄인다
  const tight = layoutColumns(m, 55)
  expect(tight.shown).toEqual([0, 1, 2, 3])
  expect(tight.widths[1]).toBeLessThan(28)
  expect(tight.widths[2]).toBe(4)
  // 더 좁으면 drop 이 큰 열부터 숨긴다
  expect(layoutColumns(m, 35).shown).toEqual([0, 1, 3])
})

test('상자 폭: 넓은 화면에서는 내용 폭에서 멈추고 좁은 화면에서는 화면 폭에 맞춘다', () => {
  const cols = [{ title: '이름', width: 11 }, { title: '상태', width: 26 }]
  const rows = [[{ text: 'abc-1234' }, { text: '#1168 👥 1/2' }]]
  const wide = fitBoxWidth(300, [{ cols, rows }])
  expect(wide).toBeLessThan(100)
  expect(wide).toBeGreaterThanOrEqual(40)
  expect(fitBoxWidth(200, [{ cols, rows }])).toBe(wide)
  expect(fitBoxWidth(30, [{ cols, rows }])).toBe(30)
  expect(fitBoxWidth(50, [{ cols, rows: [[{ text: 'a'.repeat(30) }, { text: 'b'.repeat(30) }]] }])).toBe(50)
  // 함께 보이는 한 줄 글이 더 길면 그 폭까지 넓힌다
  expect(fitBoxWidth(300, [{ cols, rows }], [90])).toBe(94)
})

test('max 를 주지 않은 열은 60칸을 넘는 내용도 화면이 넓으면 다 보인다', async () => {
  const long = 'x'.repeat(90)
  const cols = measureColumns([{ title: '칸', width: 4 }], [[{ text: long }]])
  expect(cols[0]?.width).toBe(90)
  expect(fitBoxWidth(200, [{ cols: [{ title: '칸', width: 4 }], rows: [[{ text: long }]] }])).toBe(94)
  expect(fitBoxWidth(60, [{ cols: [{ title: '칸', width: 4 }], rows: [[{ text: long }]] }])).toBe(60)
})

test('가로줄: 묶음 구분을 쓰면 세로줄 자리에 ┼, 아니면 이어진 ─, 표 폭을 넘지 않는다', async () => {
  expect(ruleText([3, 2], 1, 80, '┼')).toBe('────┼───')
  expect(ruleText([3, 2], 1, 80, '┴')).toBe('────┴───')
  expect(ruleText([3, 2], 1, 80)).toBe('────────')
  expect(ruleText([3, 2], 1, 5, '┼')).toBe('────┼')
})

test('행 구분선: 지정이 없으면 행마다(한 줄 행도), 지정하면 그 묶음 경계만', async () => {
  const one = [[{ text: 'a' }], [{ text: 'b' }]]
  const multi = [[{ text: 'a' }], [{ lines: [[{ text: 'b' }], [{ text: 'c' }]] }], [{ text: 'd' }]]
  expect(groupRules(one)).toEqual([false, true])
  expect(groupRules(multi)).toEqual([false, true, true])
  expect(groupRules(one, [true, false])).toEqual([false, false])
  expect(groupRules(multi, [false, false, true])).toEqual([false, false, true])
})

test('가운데 정렬 열도 폭 계산은 같다', async () => {
  const cols = [{ title: '상태', width: 4, min: 2, align: 'center' as const }, { title: '레포', width: 10 }]
  expect(measureColumns(cols, [[{ text: '⏳' }, { text: 'rms-server' }]]).map(c => c.align)).toEqual(['center', undefined])
})

test('요소 칸(node)은 열 폭을 text 로 잰다', async () => {
  const cols = [{ title: '동작', width: 2 }]
  const measured = measureColumns(cols, [[{ node: null, text: '[ 💾 ][ ✏️ ]' }]])
  expect(measured[0]?.width).toBe(cellWidth('[ 💾 ][ ✏️ ]'))
})

test('grow 열은 남는 폭을 받아 표가 주어진 폭을 채운다', async () => {
  const cols = [{ title: 'a', width: 3 }, { title: 'b', width: 5, grow: true as const }, { title: 'c', width: 2 }]
  const { widths, gap } = layoutColumns(cols, 40)
  expect(widths.reduce((x, w) => x + w, 0) + 2 * (gap * 2 + 1)).toBe(40)
  expect(widths).toEqual([3, 29, 2])
  // grow 가 없으면 남는 폭은 비워 둔다
  expect(layoutColumns([{ title: 'a', width: 3 }], 40).widths).toEqual([3])
})
