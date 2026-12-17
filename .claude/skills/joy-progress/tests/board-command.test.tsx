import { expect, mock, test } from 'claude-code/testing'

// /board 를 명령으로 점검한다: 선택지 창(인자 없음·--pin·취소), 고정·해제, 버튼, 출력 카드, 다른 레포 세션
const PLUGIN = 'joy-progress'
const CWD = '/home/u/Documents/joylangcenter'
const ARG = 'auto'
const NAME = '자동화'
const CHOICE = '자동화 (마지막·다음 실행·결과)'
const PIN_TITLE = /joy-bot 자동화/

type On = Parameters<Parameters<typeof test>[1]>[1]

const mocks = (on: On) => {
  const counter = { runs: 0 }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  on('command.register', () => ({ value: { command: 'board' } }))
  on('ui.notify', () => ({ value: undefined }))
  on('process.run', () => {
    counter.runs++
    return { value: { exitCode: 0, stdout: '{"result":{"automations":[]}}', stderr: '' } }
  })
  on('fs.read', () => ({ value: '{"id":"b"}' }))
  mock.clock(on, { now: 1_000_000 })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  return counter
}

const ask = (on: On, answer: string | null) =>
  on('tool.call', (_, e) => {
    if (e.tool !== 'AskUserQuestion') return { result: {} }
    if (answer === null) return { deny: '사용자가 취소함' }
    return { result: { questions: e.questions, answers: { [e.questions[0]?.question ?? '']: answer } } }
  })

const band = (cols: number) => ({ plugin: PLUGIN, component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: cols, scroll: { offset: 0, bodyRows: 40 } } }) as const
const text = (r: unknown) => JSON.stringify(r)

test('/board 인자 없음 → 선택지 → 출력(고정 안 됨)', async ($, on) => {
  mocks(on)
  ask(on, CHOICE)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: 'board', args: '' })
  expect(text(r)).toContain(`📋 화면 출력: ${NAME}`)
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'close' })).toBeUndefined()
  await ui.unmount()
})

test('/board --pin → 선택지 → 고정(한 줄 안내), 입력창 위 보드, 버튼', async ($, on) => {
  const counter = mocks(on)
  ask(on, CHOICE)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: 'board', args: '--pin' })
  expect(text(r)).toContain(`📌 ${NAME}을(를) 입력창 위에 고정했습니다 · 해제 /board --off`)
  expect(text(r)).not.toContain('|')
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: PIN_TITLE })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻ 새로고침' })
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  await ui.press({ key: 'close' })
  await ui.unmount()
  const after = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await after.find({ type: 'Button', key: 'close' })).toBeUndefined()
  await after.unmount()
})

test('/board 절 --pin 후 절 --off·--off, 선택지 취소', async ($, on) => {
  mocks(on)
  ask(on, null)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  expect(text(await $.command.run({ command: 'board', args: `${ARG} --pin` }))).toContain('📌')
  expect(text(await $.command.run({ command: 'board', args: `${ARG} --off` }))).toContain('고정을 해제했습니다')
  expect(text(await $.command.run({ command: 'board', args: '--off' }))).toContain('고정을 해제했습니다')
  expect(text(await $.command.run({ command: 'board', args: '' }))).toContain('선택을 취소했습니다')
  expect(text(await $.command.run({ command: 'board', args: 'xyz' }))).toContain('알 수 없는 입력입니다')
  expect(text(await $.command.run({ command: 'board', args: '-h' }))).toContain('/board 사용법')
})

test('출력 카드: 여러 mod 이름이 붙은 결과에서도 그리고 [↻] 가 새로 읽는다', async ($, on) => {
  const counter = mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'CommandOutput', surface: 'terminal', viewport: { columns: 160, rows: 40 }, props: { command: 'board', text: `a+b+${PLUGIN}: 📋 화면 출력: ${NAME}\n\n…`, isErrored: false } } as never)
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻ 새로고침' })
  expect(await ui.find({ type: 'Button', key: 'close' })).toBeUndefined()
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  await ui.unmount()
})

test('다른 레포 세션에서는 /board 를 다음 mod 에 넘긴다', async ($, on) => {
  mocks(on)
  on('command.run', () => ({ text: '다음 mod 의 답' }))
  await $.session.start({ cwd: '/home/u/elsewhere', surface: 'terminal', isInteractive: true })
  expect(text(await $.command.run({ command: 'board', args: ARG }))).toContain('다음 mod 의 답')
})

test('Claude 본문의 커밋 메시지 코드 블록을 본문 아래 카드로', async ($, on) => {
  mocks(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const msg = ['*repo-a* — 새 파일 `x.ts`', '```', 'feat: 무엇을 한다', '', '- 첫째', '', 'Co-Authored-By: Claude <c@x>', '```'].join('\n')
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, component: 'AssistantMessage', surface, props: { text: msg, isFirstOfReply: true } })
    expect(await ui.find({ type: 'Text', text: 'engine' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '✍️ 커밋 메시지 · repo-a' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  🆕 x.ts' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'feat: 무엇을 한다' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Co-Authored-By: Claude <c@x>' })).toBeDefined()
    await ui.unmount()
  }
})
