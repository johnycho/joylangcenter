import { expect, test } from 'claude-code/testing'

import { PIN_CHOICE, PRINT_CHOICE, PRINT_HEAD, isPrintedOutput, parseStatusCommand, runStatus, statusUsage } from '../hooks/status-command'

test('상태 명령 인자를 읽는다', async () => {
  expect(parseStatusCommand('')).toEqual({ op: 'print' })
  expect(parseStatusCommand(' --pin ')).toEqual({ op: 'pin' })
  expect(parseStatusCommand('--OFF')).toEqual({ op: 'off' })
  expect(parseStatusCommand('-h')).toEqual({ op: 'help' })
  expect(parseStatusCommand('--help')).toEqual({ op: 'help' })
  expect(parseStatusCommand('xyz')).toEqual({ op: 'unknown', word: 'xyz' })
  expect(parseStatusCommand('--pin extra')).toEqual({ op: 'unknown', word: 'extra' })
})

test('출력·고정·해제·사용법·알 수 없는 입력', async () => {
  const state = { pinned: false, refreshed: 0 }
  const hooks = { setPinned: async (on: boolean) => void (state.pinned = on), refresh: async () => void state.refreshed++, summary: async () => '요약' }
  expect((await runStatus('demo-status', '데모 상태', '', hooks)).text).toBe(`${PRINT_HEAD}데모 상태\n\n요약`)
  expect(state).toEqual({ pinned: false, refreshed: 1 })
  expect((await runStatus('demo-status', '데모 상태', '--pin', hooks)).text).toBe('📌 입력창 위에 고정했습니다: 데모 상태  해제 /demo-status --off')
  expect(state.pinned).toBe(true)
  expect((await runStatus('demo-status', '데모 상태', '--off', hooks)).text).toBe('입력창 위 고정을 해제했습니다.')
  expect(state.pinned).toBe(false)
  expect((await runStatus('demo-status', '데모 상태', '--help', hooks)).text).toContain('**/demo-status 사용 방법**')
  expect((await runStatus('demo-status', '데모 상태', 'xyz', hooks)).text).toContain('알 수 없는 입력입니다: `xyz` (받은 입력: `xyz`)')
  expect(statusUsage('demo-status', '데모 상태')).toContain('| `/demo-status --pin` |')
})

test('출력 카드 판별: 플러그인 이름이 앞에 붙어도', async () => {
  expect(isPrintedOutput(`${PRINT_HEAD}데모 상태\n\n요약`)).toBe(true)
  expect(isPrintedOutput(`a+b+c: ${PRINT_HEAD}데모 상태\n\n…`)).toBe(true)
  expect(isPrintedOutput('📌 입력창 위에 고정했습니다: 데모 상태')).toBe(false)
})

test('인자 없이 실행하면 출력·고정을 고르게 묻고, 창을 닫으면 출력한다', async () => {
  const state = { pinned: false, asked: [] as string[] }
  const base = { setPinned: async (on: boolean) => void (state.pinned = on), refresh: async () => undefined, summary: async () => '요약' }
  const pick = (answer: string | null) => ({
    ...base,
    ask: async (q: string, o: readonly string[]) => {
      state.asked.push(`${q} ${o.join('/')}`)
      if (answer === null) throw new Error('닫음')
      return answer
    },
  })
  expect((await runStatus('demo-status', '데모 상태', '', pick(PIN_CHOICE))).text).toContain('📌 입력창 위에 고정했습니다')
  expect(state.pinned).toBe(true)
  expect((await runStatus('demo-status', '데모 상태', '', pick(PRINT_CHOICE))).text).toBe(`${PRINT_HEAD}데모 상태\n\n요약`)
  expect((await runStatus('demo-status', '데모 상태', '', pick(null))).text).toBe(`${PRINT_HEAD}데모 상태\n\n요약`)
  expect(state.asked[0]).toBe(`데모 상태 화면을 어떻게 볼까요? ${PRINT_CHOICE}/${PIN_CHOICE}`)
})
