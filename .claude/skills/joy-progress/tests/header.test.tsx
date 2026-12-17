import { expect, test } from 'claude-code/testing'

import { CLOSE_LABEL, REFRESH_LABEL, collapseHint, headerLayout, refreshLabelOf, refreshToast, textWidth } from '../hooks/header'

test('머리글 배치: 넓으면 한 줄, 좁으면 버튼을 아래 줄로, 더 좁으면 아이콘만', async () => {
  expect(textWidth('가a✅')).toBe(5)
  expect(textWidth(REFRESH_LABEL)).toBe(10)
  expect(textWidth(CLOSE_LABEL)).toBe(11)
  expect(headerLayout('📋 입고 현황', '', 120, true)).toBe('inline')
  expect(headerLayout('📋 입고 현황  ·  활성 티켓 3건', '', 40, true)).toBe('below')
  expect(headerLayout('📋 입고 현황', '', 25, true)).toBe('short')
  expect(headerLayout('제목', '🕒 12:00', 25, false)).toBe('below')
  expect(headerLayout('제목', '🕒 12:00', 30, false)).toBe('inline')
  expect(collapseHint(120)).toBe('[-] 를 누르면 이 영역을 접습니다')
  expect(collapseHint(40)).toBe('')
})

test('새로고침 버튼 눌림 표시와 결과 안내', async () => {
  expect(refreshLabelOf(false, false)).toBe('↻ 새로고침')
  expect(refreshLabelOf(true, false)).toBe('⏳ 새로고침 중')
  expect(refreshLabelOf(true, true)).toBe('⏳')
  expect(refreshLabelOf(false, true)).toBe('↻')
  expect(refreshToast(undefined)).toBe('↻ 새로고침했습니다')
  expect(refreshToast(new Error('gh 인증 만료'))).toBe('⚠️ 새로고침 실패: gh 인증 만료')
  // 갱신 시각 글이 붙어도 배치를 계산한다(좁으면 버튼을 아래로)
  expect(headerLayout('📋 티켓 상태', '12:34:56 갱신', 40, false)).toBe('below')
})
