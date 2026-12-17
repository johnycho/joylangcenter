import { expect, test } from 'claude-code/testing'

import { PRINT_HEAD, printedSections, runBoard } from '../hooks/board'
import type { BoardSpec } from '../hooks/board'

// /board 공용 처리를 옵션 조합으로 점검한다(절 이름은 가짜 — 실제 절은 mod 마다 다르다).
// 선택지 창이 뜨는 경우(인자 없음·--pin·취소)는 각 mod 의 테스트가 명령으로 점검한다(선택지 창은 mod 의 $ 로만 띄울 수 있다)
const SPEC: BoardSpec<'alpha' | 'beta' | 'gamma'> = {
  order: ['alpha', 'beta', 'gamma'],
  aliases: { alpha: 'alpha', 알파: 'alpha', beta: 'beta', 베타: 'beta', gamma: 'gamma', 감마: 'gamma' },
  names: { alpha: '알파', beta: '베타 절', gamma: '감마' },
  choices: { alpha: '알파 (첫째)', beta: '베타 (둘째)', gamma: '감마 (셋째)' },
  legend: '`alpha` · `beta` · `gamma`',
}

type On = Parameters<Parameters<typeof test>[1]>[1]
type Dollar = Parameters<Parameters<typeof test>[1]>[0]

const harness = (on: On) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  const state = { pin: '', refreshed: 0 }
  const hooks = {
    getPin: async () => state.pin,
    setPin: async (p: string) => void (state.pin = p),
    refresh: async () => void state.refreshed++,
    summary: async (sections: string[]) => `요약 ${sections.join(',')}`,
  }
  let started = false
  const run = async ($: Dollar, args: string) => {
    if (!started) await $.session.start({ cwd: '/elsewhere', surface: 'terminal', isInteractive: true })
    started = true
    return runBoard($, SPEC, args, hooks)
  }
  return { state, run }
}

test('/board 절 지정: 하나·쉼표·띄어쓰기·전각 쉼표·한글·띄어 쓴 이름 → 출력', async ($, on) => {
  const { state, run } = harness(on)
  for (const args of ['alpha', 'alpha,beta', 'alpha beta', 'alpha，beta', '알파, 베타', '베타 절 알파']) {
    const r = await run($, args)
    expect(r.text.startsWith(PRINT_HEAD)).toBe(true)
  }
  expect((await run($, 'gamma,alpha')).text.split('\n')[0]).toBe(`${PRINT_HEAD}알파 · 감마`)
  expect(state.pin).toBe('')
})

test('/board 절 --pin → 고정. 다시 고정하면 이전 고정을 바꾼다(더하지 않음)', async ($, on) => {
  const { state, run } = harness(on)
  await run($, 'alpha --pin')
  expect(state.pin).toBe('alpha')
  await run($, 'beta,gamma --pin')
  expect(state.pin).toBe('beta,gamma')
})

test('/board --off: 전체 해제, 절만 해제, 고정 없을 때', async ($, on) => {
  const { state, run } = harness(on)
  expect((await run($, '--off')).text).toBe('입력창 위 고정을 해제했습니다.')
  await run($, 'alpha,beta --pin')
  expect((await run($, 'alpha --off')).text).toBe('고정에서 뺐습니다: 알파 · 남은 고정: 베타 절')
  expect(state.pin).toBe('beta')
  await run($, '--off')
  expect(state.pin).toBe('')
})

test('/board --help·-h → 사용법, 알 수 없는 절·옵션 → 받은 입력과 못 읽은 단어', async ($, on) => {
  const { run } = harness(on)
  expect((await run($, '--help')).text).toContain('**/board 사용법**')
  expect((await run($, '-h')).text).toContain('`/board --off`')
  expect((await run($, 'xyz')).text).toContain('알 수 없는 입력입니다: `xyz` (받은 입력: `xyz`)')
  expect((await run($, 'alpha --foo')).text).toContain('알 수 없는 입력입니다: `--foo` (받은 입력: `alpha --foo`)')
})

test('여러 mod 이름이 붙은 결과 앞 글자에서도 출력 절을 읽는다', async () => {
  expect(printedSections(SPEC, `a+b+c: ${PRINT_HEAD}알파 · 베타 절\n\n…`)).toEqual(['alpha', 'beta'])
  expect(printedSections(SPEC, '📌 입력창 위에 고정했습니다: 알파 · 해제 /board --off')).toEqual([])
})

test('절이 하나면 선택지 창 없이 바로 그 절을 출력·고정한다', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  await $.session.start({ cwd: '/elsewhere', surface: 'terminal', isInteractive: true })
  const one: BoardSpec<'solo'> = { order: ['solo'], aliases: { solo: 'solo' }, names: { solo: '하나' }, choices: { solo: '하나 (설명)' }, legend: '`solo`' }
  let pin = ''
  const hooks = { getPin: async () => pin, setPin: async (p: string) => void (pin = p), refresh: async () => undefined, summary: async () => '요약' }
  expect((await runBoard($, one, '', hooks)).text).toBe(`${PRINT_HEAD}하나\n\n요약`)
  expect((await runBoard($, one, '--pin', hooks)).text).toBe('📌 입력창 위에 고정했습니다: 하나 · 해제 /board --off')
  expect(pin).toBe('solo')
})
