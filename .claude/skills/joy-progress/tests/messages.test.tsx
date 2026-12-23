import { expect, mock, test } from 'claude-code/testing'

import { parseMarkdown } from '../hooks/markdown'
import { isReviewFormat, parseAgentResult, parseIncoming } from '../hooks/messages'
import { wideCount } from '../hooks/table'

test('받은 메시지·하위 에이전트 결과를 읽는다', async () => {
  expect(parseIncoming('[Subagent hand-back]\n## 결과\n끝', 'general-purpose', 'unclassified')).toEqual({ from: 'general-purpose', icon: '🤖', lines: ['## 결과', '끝'], more: 0 })
  expect(parseIncoming('<cross-session-message from-name="s">안녕</cross-session-message>').icon).toBe('📨')
  expect(parseAgentResult('빌드 실패').outcome).toBe('fail')
  expect(isReviewFormat('## Critical\n- a')).toBe(true)
  expect(parseMarkdown('# 제목\n- a\n  - b').map(b => b.kind)).toEqual(['heading', 'list', 'list'])
})

const PLUGIN = 'joy-progress'
const CWD = '/home/u/Documents/joylangcenter'

const mocks = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  on('command.register', () => ({ value: { command: 'bot-status' } }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'offline' } }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  mock.clock(on, { now: 1_000_000 })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
}

test('받은 메시지는 펼친 카드, 리뷰 형식이 아닌 하위 에이전트 결과는 실행 기록 아래 카드', async ($, on) => {
  mocks(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  let id = ''
  on('tool.call', (_, e) => {
    id = e.tool_use_id
    const text = '## 결과\n- **빌드** 통과'
    return { result: { status: 'completed', agentId: 'a', content: [{ type: 'text', text }] }, text }
  })
  await $.session.start({ cwd: '/home/u/Documents/joylangcenter', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Agent', description: '빌드 확인', prompt: '빌드', subagent_type: 'general-purpose' })
  for (const surface of ['terminal', 'desktop'] as const) {
    const msg = await $.ui.mount({ plugin: 'joy-progress', component: 'UserMessage', surface, props: { text: '[Subagent hand-back]\n## 결과\n끝', origin: { kind: 'unclassified' }, isExpanded: false, from: { name: 'general-purpose' } } })
    expect(await msg.find({ type: 'Text', text: '🤖 general-purpose' })).toBeDefined()
    expect(await msg.find({ type: 'Text', text: '결과' })).toBeDefined()
    await msg.unmount()
    const open = await $.ui.mount({ plugin: 'joy-progress', component: 'UserMessage', surface, props: { text: '끝', origin: { kind: 'unclassified' }, isExpanded: true, from: { name: 'g' } } })
    expect((await open.find({ type: 'Text' }))?.text).toBe('engine')
    await open.unmount()
    const row = await $.ui.mount({ plugin: 'joy-progress', component: 'ToolUse', surface, props: { tool_use_id: id, tool: 'Agent', input: {}, isRunning: false, isErrored: false, isInterrupted: false } })
    expect(await row.find({ type: 'Text', text: '🤖 하위 에이전트 결과' })).toBeDefined()
    expect(await row.find({ type: 'Text', text: '빌드' })).toBeDefined()
    await row.unmount()
  }
})

test('그림 문자 뒤에 FE0F 가 붙어도 한 개로 센다', async () => {
  expect(wideCount([{ text: '⏭️ x' }, { text: '🚩 a' }, { text: '🔑 b' }])).toBe(3)
})

test('작업용 마크다운 Write·커밋 메시지 실행 기록 아래 초안 카드', async ($, on) => {
  mocks(on)
  const ids: string[] = []
  on('tool.call', (_, e) => {
    ids.push(e.tool_use_id)
    return e.tool === 'Bash' ? { result: { stdout: '', stderr: '', interrupted: false }, text: '' } : { result: { type: 'create', filePath: '/tmp/specs/a.md', content: '', structuredPatch: [], originalFile: null } }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Write', file_path: '/tmp/x/specs/a.md', content: '# 지시\n- [ ] 첫 일' })
  await $.tool.call({ tool: 'Write', file_path: '/home/u/repo/README.md', content: '# 문서' })
  await $.tool.call({ tool: 'Bash', command: 'git commit -m "feat: 무엇"' })
  const row = (id: string, tool: string) => ({ plugin: PLUGIN, component: 'ToolUse', props: { tool_use_id: id, tool, input: {}, isRunning: false, isErrored: false, isInterrupted: false } }) as const
  for (const surface of ['terminal', 'desktop'] as const) {
    const w = await $.ui.mount({ ...row(ids[0] ?? '', 'Write'), surface })
    expect(await w.find({ type: 'Text', text: '📋 작업 지시서  a.md' })).toBeDefined()
    await w.unmount()
    const doc = await $.ui.mount({ ...row(ids[1] ?? '', 'Write'), surface })
    expect(await doc.find({ type: 'Text', text: /README/ })).toBeUndefined()
    await doc.unmount()
    const c = await $.ui.mount({ ...row(ids[2] ?? '', 'Bash'), surface })
    expect(await c.find({ type: 'Text', text: 'feat: 무엇' })).toBeDefined()
    await c.unmount()
  }
})

test('고정 화면의 새로고침·고정 해제 버튼', async ($, on) => {
  let runs = 0
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  on('command.register', () => ({ value: { command: 'bot-status' } }))
  on('process.run', () => {
    runs++
    return { value: { exitCode: 0, stdout: '{"result":{"automations":[]}}', stderr: '' } }
  })
  on('fs.read', () => ({ value: '{"id":"b"}' }))
  mock.clock(on, { now: 1_000_000 })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'bot-status', args: '--pin' })
  const band = { plugin: PLUGIN, component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 120, scroll: { offset: 0, bodyRows: 30 } } } as const
  const ui = await $.ui.mount({ ...band, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'close' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻ ' })
  const before = runs
  await ui.press({ key: 'refresh' })
  expect(runs).toBeGreaterThan(before)
  await ui.press({ key: 'close' })
  await ui.unmount()
  const after = await $.ui.mount({ ...band, surface: 'terminal' })
  // 고정을 풀어도 경고가 있으면 표는 남고, 그 [✕] 는 표를 이 세션에서 숨긴다
  expect(await after.find({ type: 'Button', key: 'refresh' })).toBeDefined()
  await after.press({ key: 'close' })
  await after.unmount()
  const gone = await $.ui.mount({ ...band, surface: 'terminal' })
  expect(await gone.find({ type: 'Button', key: 'refresh' })).toBeUndefined()
  await gone.unmount()
})
