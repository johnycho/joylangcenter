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

const mocks = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', () => ({ value: '/home/u' }))
  on('command.register', () => ({ value: { command: 'board' } }))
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
