import { expect, test } from 'claude-code/testing'

import { BOARD, activeAccount, ago, isRunning, parseLoose, statusCell, warningsOf, when } from '../hooks/register'
import { parseBoard } from '../hooks/board'

test('제어 문자가 섞인 Orca JSON 을 읽는다', async () => {
  expect(parseLoose('{"a":"줄\n바꿈"}')).toEqual({ a: '줄 바꿈' })
})

test('실행 결과 칸', async () => {
  expect(statusCell('completed', '').text).toBe('✅')
  expect(statusCell('skipped_precheck', 'no new post').text).toBe('⏭️ no new post')
  expect(statusCell('failed', 'boom').text).toBe('❌ boom')
  expect(statusCell('running', '').text).toBe('▶')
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

test('경고가 없고 실행 중이 아니면 입력창 위 표를 숨길 조건이 된다', async () => {
  const base = { automations: [{ name: 'a', enabled: true, lastRunAt: null, nextRunAt: null, status: 'completed', note: '' }], failed: [], dirty: 0, ghAccount: 'johnycho', readAt: 0, error: '' }
  expect(warningsOf(base)).toEqual([])
  expect(isRunning(base)).toBe(false)
  expect(warningsOf({ ...base, dirty: 2 }).length).toBe(1)
  expect(warningsOf({ ...base, failed: ['x-failed'] }).length).toBe(1)
  expect(isRunning({ ...base, automations: [{ ...base.automations[0]!, status: 'running' }] })).toBe(true)
})

test('/board 인자를 읽는다', async () => {
  expect(parseBoard(BOARD, '자동화 --pin')).toEqual({ op: 'show', sections: ['auto'], display: 'pin' })
  expect(BOARD.order).toEqual(['auto'])
  expect(parseBoard(BOARD, '')).toEqual({ op: 'choose', display: 'print' })
  expect(parseBoard(BOARD, 'joy')).toMatchObject({ op: 'unknown' })
})
