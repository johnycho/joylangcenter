import { expect, test } from 'claude-code/testing'

import { SPIN_EVERY, activeAccount, ago, frameDue, runningText, isRunning, isRunningStatus, failReason, noteOf, shownFallbackRun, nameCells, orderRows, parseLoose, periodText, isFallbackName, statusCell, warningsOf, when } from '../hooks/register'

test('제어 문자가 섞인 Orca JSON 을 읽는다', async () => {
  expect(parseLoose('{"a":"줄\n바꿈"}')).toEqual({ a: '줄 바꿈' })
})

test('실행 결과 칸', async () => {
  expect(statusCell('completed', '').text).toBe('✅ 완료')
  expect(statusCell('skipped_precheck', 'no new post (latest 1797933237, handled 1797933237)').text).toBe('⏭️ 건너뜀: 새 글 없음')
  expect(statusCell('skipped_precheck', 'new: none | skipped: none | []').text).toBe('⏭️ 건너뜀: 새 문의 없음')
  expect(statusCell('skipped_precheck', 'ORCA_QUOTA_ROUTE_FALLBACK').text).toBe('⏭️ 건너뜀: Claude 한도 초과로 Codex 대체 실행에 넘김')
  expect(statusCell('skipped_precheck', '').text).toBe('⏭️ 건너뜀')
  expect(statusCell('skipped_precheck', '처음 보는 문구').text).toBe('⏭️ 건너뜀: 처음 보는 문구')
  expect(statusCell('failed', 'boom').text).toBe('❌ 실패: boom')
  expect(statusCell('running', '').text).toBe('⏳ 실행 중')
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
  expect(isFallbackName('네이버 새 글 반영 (Codex 대체)')).toBe(true)
  expect(isFallbackName('네이버 새 글 반영')).toBe(false)
  expect(isFallbackName('평일 출근 예비 기록(Codex)')).toBe(false)
  expect(periodText('* * * * *')).toBe('1분마다')
  expect(periodText('*/10 * * * *')).toBe('10분마다')
  expect(periodText('1-59/10 * * * *')).toBe('10분마다')
  expect(periodText('30 7,16 * * 1-5')).toBe('평일 07:30·16:30')
  expect(periodText('1 9-23 * * 1')).toBe('매주 월 9~23시 매시')
  expect(periodText('FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0')).toBe('매주 월 09:00')
  expect(periodText('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=48')).toBe('평일 07:48')
  expect(periodText('이상한 값')).toBe('')
  const row = { enabled: true, lastRunAt: null, nextRunAt: null, status: '', note: '' }
  expect(nameCells({ ...row, name: '네이버 새 글 반영', rrule: '*/10 * * * *' })).toEqual({ title: '네이버 새 글 반영', period: '10분마다' })
  expect(nameCells({ ...row, name: '네이버 새 글 반영', rrule: '' })).toEqual({ title: '네이버 새 글 반영', period: '—' })
  expect(nameCells({ ...row, name: '네이버 새 글 반영 (Codex 대체)', rrule: '1-59/10 * * * *' })).toEqual({ title: '└ Codex 대체 실행', period: 'Claude 한도 초과 시' })
  expect(orderRows(['b (Codex 대체)', 'a', 'b', 'a (Codex 대체)'].map(name => ({ ...row, name }))).map(r => r.name)).toEqual(['a', 'a (Codex 대체)', 'b', 'b (Codex 대체)'])
})

test('실행 중 모래시계는 고정 화면에서만 약 1초마다 바뀐다', async () => {
  expect(runningText(undefined)).toBe('⏳ 실행 중')
  expect(runningText(0)).toBe('⏳ 실행 중')
  expect(runningText(1)).toBe('⌛ 실행 중')
  const base = { waiting: false, busy: false, pinned: true, running: true, count: SPIN_EVERY }
  expect(frameDue(base)).toBe(true)
  expect(frameDue({ ...base, count: SPIN_EVERY + 1 })).toBe(false)
  // 고정하지 않았거나 실행 중이 아니면 다시 그리지 않는다(자동화 세션 화면이 멈춰야 Orca 가 끝난 것을 안다)
  expect(frameDue({ ...base, pinned: false })).toBe(false)
  expect(frameDue({ ...base, running: false })).toBe(false)
  expect(frameDue({ ...base, pinned: false, waiting: true, count: 1 })).toBe(true)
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


test('dispatch_failed 는 실행 중이 아니라 실패로 보인다', async () => {
  expect(statusCell('dispatch_failed', 'The agent hit its weekly limit.').text).toBe('❌ 실패: Claude 주간 사용 한도 초과')
  expect(isRunningStatus('dispatch_failed')).toBe(false)
  expect(isRunningStatus('dispatched')).toBe(true)
  expect(noteOf({ status: 'dispatch_failed', error: 'boom' })).toBe('boom')
  expect(noteOf({ status: 'skipped_precheck', precheckResult: { stdout: 'no new post\n둘째 줄' } })).toBe('no new post')
})

test('대체 실행 줄은 원본 실패 뒤의 완료를 건너뜀에 가리지 않고 보인다', async () => {
  const skip = (t: number) => ({ status: 'skipped_precheck', createdAt: t })
  const runs = [skip(50), skip(40), { status: 'completed', createdAt: 30 }, skip(20), { status: 'completed', createdAt: 5 }]
  expect(shownFallbackRun(runs, { status: 'dispatch_failed', createdAt: 10 })?.createdAt).toBe(30)
  // 원본이 그 뒤에 다시 돌았으면 예전 완료는 보이지 않고 최근 실행을 보인다
  expect(shownFallbackRun(runs, { status: 'completed', createdAt: 45 })?.createdAt).toBe(50)
  expect(shownFallbackRun(runs, undefined)?.createdAt).toBe(50)
  expect(shownFallbackRun([], { status: 'failed', createdAt: 1 })).toBeUndefined()
})

test('실패 사유를 한글로 바꿔 쓴다', async () => {
  expect(failReason('The agent hit its weekly limit.')).toBe('Claude 주간 사용 한도 초과')
  expect(failReason('Cancelled before Orca saw it finish.')).toBe('도중에 중단됨(완료 여부 모름)')
  expect(failReason('API Error: Unable to connect to API: SSL certificate verification')).toBe('인터넷 연결 문제(보안 인증서 오류)')
  expect(failReason("API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)")).toBe('인터넷 연결 문제(서버 접속 안 됨)')
  expect(failReason('Precheck exited with code 2.')).toBe('실행 전 점검 스크립트 오류(코드 2)')
  expect(failReason('처음 보는 오류')).toBe('처음 보는 오류')
  expect(statusCell('failed', 'boom').text).toBe('❌ 실패: boom')
})
