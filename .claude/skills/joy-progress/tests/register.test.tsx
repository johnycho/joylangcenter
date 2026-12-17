import { expect, test } from 'claude-code/testing'

import { activeAccount, ago, parseLoose, statusCell, when } from '../hooks/register'

test('제어 문자가 섞인 Orca JSON 을 읽는다', async () => {
  expect(parseLoose('{"a":"줄\n바꿈"}')).toEqual({ a: '줄 바꿈' })
})

test('실행 결과 칸', async () => {
  expect(statusCell('completed', '').text).toBe('✅ 완료')
  expect(statusCell('skipped_precheck', 'no new post').text).toBe('💤 건너뜀 · no new post')
  expect(statusCell('failed', 'boom').text).toBe('❌ 실패 · boom')
})

test('시각 표시', async () => {
  const now = new Date(2026, 11, 17, 15, 0).getTime()
  expect(ago(now - 12 * 60_000, now)).toBe('12분 전')
  expect(ago(null, now)).toBe('—')
  expect(when(new Date(2026, 11, 17, 15, 40).getTime(), now)).toBe('15:40')
  expect(when(new Date(2026, 11, 21, 9, 0).getTime(), now)).toBe('월 09:00')
})

test('gh 활성 계정', async () => {
  expect(activeAccount('  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: true')).toBe('johnycho')
})
