import { expect, test } from 'claude-code/testing'

import { BUSY_FRAMES, BUSY_LABEL, CLOSE_LABEL, REFRESH_LABEL, busyLabelOf, buttonsWidth, collapseHint, refreshToast, textWidth } from '../hooks/header'

test('머리글 버튼: 늘 아이콘만, 새로고침 중에도 버튼 영역 폭이 같다', async () => {
  expect(textWidth('가a✅')).toBe(5)
  expect(REFRESH_LABEL.trimEnd()).toBe('↻')
  expect(CLOSE_LABEL).toBe('✕')
  expect(BUSY_LABEL).toBe('⏳')
  // 새로고침 버튼은 ✕ 처럼 이름 양옆 빈칸이 같다(이름 뒤 빈칸 없음)
  expect(REFRESH_LABEL).toBe('↻')
  // 버튼 둘(이름 + 네 칸)과 사이 한 칸
  // 버튼 영역은 새로고침 중 ⏳ 가 들어가는 폭으로 고정
  expect(buttonsWidth(true)).toBe(textWidth(BUSY_LABEL) + 4 + 1 + textWidth(CLOSE_LABEL) + 4)
  expect(buttonsWidth(false)).toBe(textWidth(BUSY_LABEL) + 4)
  expect(collapseHint(120)).toBe('[-] 를 누르면 이 영역을 접습니다')
  expect(collapseHint(40)).toBe('')
})

test('새로고침 중 모래시계: 프레임마다 뒤집히고 폭은 같다', async () => {
  expect(busyLabelOf(0)).toBe('⏳')
  expect(busyLabelOf(3)).toBe('⏳')
  expect(busyLabelOf(4)).toBe('⌛')
  expect(busyLabelOf(7)).toBe('⌛')
  expect(busyLabelOf(8)).toBe('⏳')
  for (const f of BUSY_FRAMES) expect(textWidth(f)).toBe(textWidth(BUSY_LABEL))
})

test('새로고침 결과 안내', async () => {
  expect(refreshToast(undefined)).toBe('↻ 새로고침했습니다')
  expect(refreshToast(new Error('gh 인증 만료'))).toBe('⚠️ 새로고침 실패: gh 인증 만료')
})
