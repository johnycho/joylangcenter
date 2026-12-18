import { expect, test } from 'claude-code/testing'

import { parseAnswerDrafts } from '../hooks/drafts'
import { isLedgerHeader, parseLedgerTable, parsePendingFeedback, parseRuleSyncCheck, ruleSyncCommandOf } from '../hooks/rulesync'

// 두 원장 스크립트(=== F… 머리 형식, [M…] 머리 형식)의 실제 출력 형식
const BLOG_TABLE = ['미처리 1건: F0167 (먼저 resolve)', '| id | 메시지 | 처리 | 근거 |', '|---|---|---|---|', "| F0165 | 표가 잘려 \\| 안 보임 | 피드백아님 | 확인 질문<br>시험: 문장 → [x] |"].join('\n')
const MAG_TABLE = ['| id | 메시지 | 처리 | 근거 |', '|---|---|---|---|', "| M0006 | 자동화에서 매거진 파일을 커밋안하지않나 | 작업방식 | .claude/skills/magazine-rule-sync/feedback.py ∋ '매거진 규칙·자동화 파일' |", '', '1건(작업 명령·알림 자동 처리 제외)'].join('\n')

test('대응표: 두 스크립트 형식을 같은 행으로 읽는다', async () => {
  expect(parseLedgerTable(BLOG_TABLE)).toEqual([{ id: 'F0165', message: '표가 잘려 | 안 보임', kind: '피드백아님', note: '확인 질문\n시험: 문장 → [x]' }])
  expect(parseLedgerTable(MAG_TABLE)).toEqual([{ id: 'M0006', message: '자동화에서 매거진 파일을 커밋안하지않나', kind: '작업방식', note: ".claude/skills/magazine-rule-sync/feedback.py ∋ '매거진 규칙·자동화 파일'" }])
  expect(parseLedgerTable('승인 대기 중인 처리 결과 없음')).toEqual([])
  expect(isLedgerHeader('| 피드백 | 처리 | 반영 위치 |')).toBe(true)
  expect(isLedgerHeader('| 티켓 | 단계 |')).toBe(false)
})

test('미처리 피드백: 두 머리 줄 형식', async () => {
  const fHead = '=== F0159 (2026-12-17T13:02:15)\n여러 줄\n내용\n\n=== F0160 (2026-12-17T13:30:13)\n둘째\n\n미처리 2건. 각각 feedback.py resolve <id> <처리> ... 로 처리 결과를 붙인다.'
  expect(parsePendingFeedback(fHead)).toEqual([
    { id: 'F0159', ts: '2026-12-17T13:02:15', who: '', text: '여러 줄\n내용' },
    { id: 'F0160', ts: '2026-12-17T13:30:13', who: '', text: '둘째' },
  ])
  const mag = '[M0693] 2026-12-17T10:11:40 (claude)\n티켓 상태\n\n[M0702] 2026-12-17T10:55:05 (codex)\n어제 작업\n\n미처리 2건'
  expect(parsePendingFeedback(mag)).toEqual([
    { id: 'M0693', ts: '2026-12-17T10:11:40', who: 'claude', text: '티켓 상태' },
    { id: 'M0702', ts: '2026-12-17T10:55:05', who: 'codex', text: '어제 작업' },
  ])
  expect(parsePendingFeedback('미처리 메시지 없음')).toEqual([])
})

test('확인 결과·명령 판별', async () => {
  expect(parseRuleSyncCheck('  - 승인 뒤 파일이 바뀜: 다시 승인', true)).toEqual({ ok: false, reasons: ['승인 뒤 파일이 바뀜: 다시 승인'], summary: '' })
  expect(parseRuleSyncCheck('매거진 규칙·자동화 파일 변경: a.md\n- 사용자 승인이 없습니다(approve.sh)', true).reasons).toEqual(['사용자 승인이 없습니다(approve.sh)'])
  expect(parseRuleSyncCheck('rule-sync 확인 완료: 모든 메시지 처리', false).ok).toBe(true)
  expect(ruleSyncCommandOf('python3 .ai-agent-common/skills/rule-sync/feedback.py table')).toBe('table')
  expect(ruleSyncCommandOf('python3 .ai-agent-common/skills/magazine-rule-sync/feedback.py pending')).toBe('pending')
  expect(ruleSyncCommandOf('python3 feedback.py resolve F1 작업방식')).toBe(null)
  // 이어 실행하면 승인 전에 볼 대응표를 고른다
  expect(ruleSyncCommandOf('python3 .ai-agent-common/skills/rule-sync/feedback.py pending && python3 .ai-agent-common/skills/rule-sync/feedback.py table')).toBe('table')
})

test('답변 본문 속 대응표는 rule-sync 대응표 카드로', async () => {
  const found = parseAnswerDrafts(`대응표입니다.\n\n${MAG_TABLE}\n\n승인해 주세요.`)
  expect(found.map(d => d.label)).toEqual(['rule-sync 대응표'])
  expect(found[0]?.rows?.[0]?.id).toBe('M0006')
})
