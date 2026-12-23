import { expect, test } from 'claude-code/testing'

import { cardText, elementText, withCopyButtons } from '../hooks/copy'

// 모든 카드 제목 줄에 복사 버튼을 붙이고, 누르면 카드 글 전체(제목부터)를 복사한다

test('카드 글: 세로 상자는 줄로, 가로 상자는 한 줄로, 가로줄·버튼은 뺀다', async () => {
  const card = {
    type: 'Box',
    props: { borderStyle: 'round' },
    children: [
      { type: 'Box', props: { flexDirection: 'row' }, children: [{ type: 'Text', children: ['📝 제목'] }, { type: 'Button', props: { label: 'x' } }] },
      { type: 'Text', children: ['┄┄┄┄'] },
      { type: 'Text', children: ['본문 ', '한 줄'] },
    ],
  }
  expect(cardText(card)).toBe('📝 제목\n본문 한 줄')
  expect(elementText(null)).toBe('')
})

test('여러 mod 가 같은 카드를 감싸도 복사 버튼은 하나', async () => {
  const mk = (type: string) => (props: Record<string, unknown>, ...children: unknown[]) => ({ type, props, children })
  const ui = { Box: (p: Record<string, unknown>) => ({ type: 'Box', props: p, children: p.children }), Button: (p: Record<string, unknown>) => ({ type: 'Button', props: p }) }
  void mk
  const card = { type: 'Box', props: { borderStyle: 'round' }, children: [{ type: 'Text', children: ['📝 제목'] }, { type: 'Text', children: ['본문'] }] }
  const once = withCopyButtons(ui, card, () => {})
  const twice = withCopyButtons(ui, once, () => {})
  expect(JSON.stringify(twice)).toBe(JSON.stringify(once))
})

