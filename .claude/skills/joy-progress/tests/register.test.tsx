import { expect, test } from 'claude-code/testing'

import { activeAccount, ago, isRunning, nameCells, orderRows, parseLoose, periodText, splitName, statusCell, warningsOf, when } from '../hooks/register'

test('제어 문자가 섞인 Orca JSON 을 읽는다', async () => {
  expect(parseLoose('{"a":"줄\n바꿈"}')).toEqual({ a: '줄 바꿈' })
})

test('실행 결과 칸', async () => {
  expect(statusCell('completed', '').text).toBe('✅ 완료')
  expect(statusCell('skipped_precheck', 'no new post').text).toBe('⏭️ 건너뜀: no new post')
  expect(statusCell('failed', 'boom').text).toBe('❌ 실패: boom')
  expect(statusCell('running', '').text).toBe('▶ 실행 중')
})

test('시각 표시', async () => {
  const now = new Date(2026, 11, 17, 15, 0).getTime()
  expect(ago(now - 12 * 60_000, now)).toBe('12분 전')
  expect(ago(null, now)).toBe('—')
  expect(when(new Date(2026, 11, 17, 15, 40).getTime(), now)).toBe('오늘 15:40')
  expect(when(new Date(2026, 11, 18, 9, 0).getTime(), now)).toBe('내일 09:00')
  expect(when(new Date(2026, 11, 21, 9, 0).getTime(), now)).toBe('12/21(월) 09:00')
  expect(when(new Date(2027, 0, 1, 9, 0).getTime(), new Date(2026, 11, 31, 22, 0).getTime())).toBe('내일 09:00')
})

test('자동화 이름은 제목만, 주기는 따로', async () => {
  expect(splitName('네이버 새 글 반영 (10분)')).toEqual({ title: '네이버 새 글 반영', period: '10분', isFallback: false })
  expect(splitName('JOY 언어치료 매거진 (매주 월 9시) (Codex quota fallback)')).toEqual({ title: 'JOY 언어치료 매거진', period: '매주 월 9시', isFallback: true })
  expect(splitName('평일 출근 예비 기록(Codex)').title).toBe('평일 출근 예비 기록(Codex)')
  expect(periodText('* * * * *')).toBe('1분마다')
  expect(periodText('*/10 * * * *')).toBe('10분마다')
  expect(periodText('1-59/10 * * * *')).toBe('10분마다')
  expect(periodText('30 7,16 * * 1-5')).toBe('평일 07:30·16:30')
  expect(periodText('1 9-23 * * 1')).toBe('매주 월 9~23시 매시')
  expect(periodText('FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0')).toBe('매주 월 09:00')
  expect(periodText('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=48')).toBe('평일 07:48')
  expect(periodText('이상한 값')).toBe('')
  const row = { enabled: true, lastRunAt: null, nextRunAt: null, status: '', note: '' }
  expect(nameCells({ ...row, name: '네이버 새 글 반영 (10분)', rrule: '*/10 * * * *' })).toEqual({ title: '네이버 새 글 반영', period: '10분마다' })
  expect(nameCells({ ...row, name: '네이버 새 글 반영 (10분) (Codex quota fallback)', rrule: '1-59/10 * * * *' })).toEqual({ title: '└ Codex 대체 실행', period: 'Claude 한도 초과 시' })
  const names = orderRows(['a (10분)', 'b (10분) (Codex quota fallback)', 'b (10분)', 'a (10분) (Codex quota fallback)'].map(name => ({ ...row, name }))).map(r => r.name)
  expect(names).toEqual(['a (10분)', 'a (10분) (Codex quota fallback)', 'b (10분)', 'b (10분) (Codex quota fallback)'])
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

