import { expect, mock, test } from 'claude-code/testing'

// /bot-status 를 명령으로 점검한다: 출력·고정·해제·사용법, 버튼, 출력 카드, 다른 레포 세션
const PLUGIN = 'joy-progress'
const PERIOD = 60_000
const CWD = '/home/u/Documents/joylangcenter'
const ARG = 'auto'
const NAME = 'joy-bot 자동화'
const CHOICE = '대화창에 출력'
const PIN_TITLE = /joy-bot 자동화/
const CMD = 'bot-status'

type On = Parameters<Parameters<typeof test>[1]>[1]

const mocks = (on: On, stdout: (argv: string[]) => string = () => '{"result":{"automations":[]}}') => {
  const counter = { runs: 0 }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  on('command.register', () => ({ value: { command: CMD } }))
  on('ui.notify', () => ({ value: undefined }))
  on('process.run', (_, e) => {
    counter.runs++
    return { value: { exitCode: 0, stdout: stdout((e as { argv?: string[] }).argv ?? []), stderr: '' } }
  })
  on('fs.read', () => ({ value: '{"id":"b"}' }))
  const clock = mock.clock(on, { now: 1_000_000 })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  return Object.assign(counter, { clock })
}

const ask = (on: On, answer: string | null) =>
  on('tool.call', (_, e) => {
    if (e.tool !== 'AskUserQuestion') return { result: {} }
    if (answer === null) return { deny: '사용자가 취소함' }
    return { result: { questions: e.questions, answers: { [e.questions[0]?.question ?? '']: answer } } }
  })

const band = (cols: number) => ({ plugin: PLUGIN, component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: cols, scroll: { offset: 0, bodyRows: 40 } } }) as const
const text = (r: unknown) => JSON.stringify(r)

test('/bot-status 인자 없음 → 선택지 → 출력(고정 안 됨)', async ($, on) => {
  mocks(on)
  ask(on, CHOICE)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: CMD, args: '' })
  expect(text(r)).toContain(`📋 화면 출력: ${NAME}`)
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  // 고정하지 않았으므로 고정 안내가 없다(경고로 저절로 보이는 표의 [✖️] 는 숨김 버튼)
  expect(await ui.find({ type: 'Text', text: /📌/ })).toBeUndefined()
  await ui.unmount()
})

test('/bot-status --pin → 선택지 → 고정(한 줄 안내), 입력창 위 보드, 버튼', async ($, on) => {
  const counter = mocks(on)
  ask(on, CHOICE)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ command: CMD, args: '--pin' })
  expect(text(r)).toContain(`📌 입력창 위에 고정했습니다: ${NAME}  해제 /${CMD} --off`)
  expect(text(r)).not.toContain('|')
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: PIN_TITLE })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '🔄' })
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  await ui.press({ key: 'close' })
  await ui.unmount()
  // 고정을 풀면 저절로 보이는 표로 돌아오고, 그 [✖️] 는 표를 숨긴다
  const after = await $.ui.mount({ ...band(160), surface: 'terminal' })
  await after.press({ key: 'close' })
  await after.unmount()
  const gone = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await gone.find({ type: 'Button', key: 'refresh' })).toBeUndefined()
  await gone.unmount()
})

test('/bot-status 절 --pin 후 절 --off·--off, 선택지 취소', async ($, on) => {
  mocks(on)
  ask(on, null)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  expect(text(await $.command.run({ command: CMD, args: '--pin' }))).toContain('📌')
  expect(text(await $.command.run({ command: CMD, args: '--off' }))).toContain('고정을 해제했습니다')
  expect(text(await $.command.run({ command: CMD, args: '--off' }))).toContain('고정을 해제했습니다')
  expect(text(await $.command.run({ command: CMD, args: '' }))).toContain(`📋 화면 출력: ${NAME}`)
  expect(text(await $.command.run({ command: CMD, args: 'xyz' }))).toContain('알 수 없는 입력입니다')
  expect(text(await $.command.run({ command: CMD, args: '-h' }))).toContain(`/${CMD} 사용 방법`)
})

test('출력 카드: 여러 mod 이름이 붙은 결과에서도 그리고 [🔄] 가 새로 읽는다', async ($, on) => {
  const counter = mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'CommandOutput', surface: 'terminal', viewport: { columns: 160, rows: 40 }, props: { command: CMD, text: `a+b+${PLUGIN}: 📋 화면 출력: ${NAME}\n\n…`, isErrored: false } } as never)
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '🔄' })
  expect(await ui.find({ type: 'Button', key: 'close' })).toBeUndefined()
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  await ui.unmount()
})

test('다른 레포 세션에서는 /bot-status 를 다음 mod 에 넘긴다', async ($, on) => {
  mocks(on)
  on('command.run', () => ({ text: '다음 mod 의 답' }))
  await $.session.start({ cwd: '/home/u/elsewhere', surface: 'terminal', isInteractive: true })
  expect(text(await $.command.run({ command: CMD, args: '' }))).toContain('다음 mod 의 답')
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
    expect(await ui.find({ type: 'Text', text: '✍️ 커밋 메시지  repo-a' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  🆕 x.ts' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'feat: 무엇을 한다' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Co-Authored-By: Claude <c@x>' })).toBeDefined()
    await ui.unmount()
  }
})

test('ReportFindings 코드 리뷰 카드와, 리뷰 형식 하위 에이전트 결과도 펼친 카드', async ($, on) => {
  mocks(on)
  let id = ''
  on('tool.call', (_, e) => {
    id = e.tool_use_id
    const text = '## Critical\n- 없음\n## Recommended\n- a.ts:1 — 이름\n## Nit\n- 주석'
    return { result: { status: 'completed', agentId: 'a', content: [{ type: 'text', text }] }, text }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Agent', description: '리뷰', prompt: '리뷰', subagent_type: 'code-reviewer' })
  const row = (tid: string, tool: string, input: unknown) => ({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: tid, tool, input, isRunning: false, isErrored: false, isInterrupted: false } }) as const
  const a = await $.ui.mount(row(id, 'Agent', {}))
  expect(await a.find({ type: 'Text', text: '🤖 하위 에이전트 결과' })).toBeDefined()
  expect(await a.find({ type: 'Text', text: '주석' })).toBeDefined()
  await a.unmount()
  const f = await $.ui.mount(row('t-f', 'ReportFindings', { findings: [{ file: 'b.ts', line: 2, severity: 'nit', summary: '요약', failure_scenario: '시나리오' }] }))
  expect(await f.find({ type: 'Text', text: '🔎 코드 리뷰  1건' })).toBeDefined()
  expect(await f.find({ type: 'Text', text: '실패 시나리오  시나리오' })).toBeDefined()
  await f.unmount()
})

test('트렌드 호 issue.json Write 와 trend-notify --dry-run 미리보기 카드', async ($, on) => {
  mocks(on)
  const ids: string[] = []
  on('tool.call', (_, e) => {
    ids.push(e.tool_use_id)
    return { result: { type: 'create', filePath: '', content: '', structuredPatch: [], originalFile: null } }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const issue = { topic: '조기 개입', area: '언어발달', why: '왜', summary: ['a', 'b', 'c'], evidence: [{ title: '논문', url: 'https://x.io', finding: '효과 있음' }], clinical: ['c1'], caution: ['w1'], questions: ['q1'] }
  await $.tool.call({ tool: 'Write', file_path: '/tmp/issue.json', content: JSON.stringify(issue) })
  const w = await $.ui.mount({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: ids[0] ?? '', tool: 'Write', input: {}, isRunning: false, isErrored: false, isInterrupted: false } })
  expect(await w.find({ type: 'Text', text: '📰 트렌드 호 초안  issue.json' })).toBeDefined()
  expect(await w.find({ type: 'Text', text: '조기 개입' })).toBeDefined()
  expect(await w.find({ type: 'Text', text: '3줄 요약' })).toBeDefined()
  await w.unmount()
  const blocks = JSON.stringify({ text: 't', blocks: [{ type: 'header', text: { type: 'plain_text', text: '📰 JOY 매거진 · Vol.3' } }, { type: 'section', text: { type: 'mrkdwn', text: '*✨ 조기 개입*' } }] })
  const d = await $.ui.mount({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: 't-d', tool: 'Bash', input: { command: 'python3 tools/joy-bot/trend-notify.py --dry-run < issue.json' }, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: blocks, stderr: '' } } })
  expect(await d.find({ type: 'Text', text: '💬 메시지 초안 미리보기' })).toBeDefined()
  expect(await d.find({ type: 'Text', text: '📰 JOY 매거진 · Vol.3' })).toBeDefined()
  await d.unmount()
})

test('[🔄] 을 누르면 다시 읽고 알림 없이 표만 다시 그리며 버튼은 첫 줄 그대로', async ($, on) => {
  const counter = mocks(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: unknown }).text ?? ''))
    return { value: undefined }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.command.run({ command: CMD, args: '--pin' })
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /갱신$/ })).toBeUndefined()
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  // 새로고침 결과는 알림으로 띄우지 않는다
  expect(toasts.filter(t => t.includes('새로고침'))).toEqual([])
  await ui.unmount()
  const after = await $.ui.mount({ ...band(160), surface: 'terminal' })
  // 머리글에는 갱신 시각을 두지 않는다
  expect(await after.find({ type: 'Text', text: /갱신$/ })).toBeUndefined()
  expect((await after.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '🔄' })
  await after.unmount()
})

test('자동화 표는 원본과 그 대체 줄을 묶고 묶음 사이에만 가로줄을 긋는다', async ($, on) => {
  const autos = ['네이버 새 글 반영', '네이버 새 글 반영 (Codex 대체)', '주간 네이버 검색 리포트', '주간 네이버 검색 리포트 (Codex 대체)', 'JOY 언어치료 매거진']
  mocks(on, argv =>
    argv.includes('list')
      ? JSON.stringify({ result: { automations: autos.map((name, i) => ({ id: String(i), name, enabled: true, rrule: '*/10 * * * *', bot: { botId: 'b' } })) } })
      : '{"result":{"runs":[]}}',
  )
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.command.run({ command: CMD, args: '--pin' })
  const ui = await $.ui.mount({ ...band(200), surface: 'terminal' })
  const rules: string[] = []
  const walk = (n: unknown) => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    const kids = (n as { children?: unknown[] }).children ?? []
    for (const c of kids) if (typeof c === 'string' && c.startsWith('─')) rules.push(c)
    kids.forEach(walk)
  }
  walk(await ui.drawn())
  // 머리글 아래 1 + 묶음 사이 2(주간 리포트 앞, 매거진 앞) + 표 끝 1. 대체 줄 앞에는 긋지 않는다
  expect(rules.length).toBe(4)
  expect(rules.slice(0, 3).every(r => r.includes('┼'))).toBe(true)
  expect(rules[3]).toContain('┴')
  expect(text(await ui.drawn())).toContain('└ Codex 대체 실행')
  await ui.unmount()
})

test('고정 보드가 입력창 위 영역 한도의 절반 이하(노드·깊이·크기)', async ($, on) => {
  mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.command.run({ command: CMD, args: '--pin' })
  const ui = await $.ui.mount({ ...band(200), surface: 'terminal' })
  const tree = await ui.drawn()
  let nodes = 0
  let depth = 0
  const walk = (n: unknown, d: number) => {
    if (n === null || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(c => walk(c, d))
    nodes++
    depth = Math.max(depth, d)
    for (const c of (n as { children?: unknown[] }).children ?? []) walk(c, d + 1)
  }
  walk(tree, 1)
  const chars = JSON.stringify(tree).length
  console.log(`MEASURE ${PLUGIN} nodes=${nodes} depth=${depth} chars=${chars}`)
  expect(depth).toBeLessThanOrEqual(16)
  expect(nodes).toBeLessThanOrEqual(10_000)
  expect(chars).toBeLessThanOrEqual(50_000)
  await ui.unmount()
})

test('session.start 가 이번 로드에서 돌지 않았어도 그리기·명령 때 주기 조회 타이머를 한 번만 건다', async ($, on) => {
  const counter = mocks(on)
  on('session.cwd', () => ({ value: '/home/u/Documents/joylangcenter' }))
  for (let i = 0; i < 2; i++) {
    const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
    await ui.unmount()
  }
  await $.command.run({ command: CMD, args: '--pin' })
  const before = counter.runs
  await counter.clock.advance(PERIOD)
  const one = counter.runs - before
  expect(one).toBeGreaterThan(0)
  await counter.clock.advance(PERIOD)
  // 타이머가 하나면 주기마다 같은 수만큼 늘어난다(둘이면 두 배)
  expect(counter.runs - before).toBe(one * 2)
})
