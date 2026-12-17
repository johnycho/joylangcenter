import { expect, test } from 'claude-code/testing'

import { adfToMarkdown, addDraft, classifyDraft, commitMessageOf, draftDocPathsOf, isWorkPath, parseAnswerDrafts, storageToMarkdown } from '../hooks/drafts'

test('작업용 경로만 초안으로 본다', async () => {
  expect(isWorkPath('/private/tmp/claude-1/x/scratchpad/a.md')).toBe(true)
  expect(isWorkPath('/tmp/a.md')).toBe(true)
  expect(isWorkPath('/repo/specs/a.md')).toBe(true)
  expect(isWorkPath('/repo/README.md')).toBe(false)
  expect(isWorkPath('/repo/blog/2026-a.mdx')).toBe(false)
  expect(isWorkPath('/tmp/blog/x.mdx')).toBe(false)
})

test('경로·내용으로 초안 종류를 정한다', async () => {
  expect(classifyDraft('/tmp/specs/a.md', '할 일')?.kind).toBe('spec')
  expect(classifyDraft('/tmp/x.txt', '[목표] 무엇\n[대상] 어디')?.icon).toBe('📋')
  expect(classifyDraft('/tmp/commit-1.md', 'feat: 제목\n\n본문')).toMatchObject({ kind: 'commit', title: 'feat: 제목', body: '본문' })
  expect(classifyDraft('/tmp/slack-reply.md', '안녕')?.label).toBe('메시지 초안')
  expect(classifyDraft('/tmp/notes.md', '# 메모')).toMatchObject({ kind: 'markdown', icon: '📝', label: '' })
  expect(classifyDraft('/tmp/pr-IBS-1.md', '## a\n## b')).toBe(null)
  expect(classifyDraft('/repo/docs/a.md', '# a')).toBe(null)
  expect(classifyDraft('/tmp/c.html', '<h2>제목</h2><p>문단 <strong>굵게</strong></p>')).toMatchObject({ kind: 'confluence', body: '## 제목\n\n문단 **굵게**' })
  const adf = JSON.stringify({ body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '링크', marks: [{ type: 'link', attrs: { href: 'https://x.io' } }] }] }] } })
  expect(classifyDraft('/tmp/jira-sync/comment-1.json', adf)).toMatchObject({ kind: 'jira', label: 'Jira 댓글 초안', body: '[링크](https://x.io)' })
})

test('ADF·storage HTML 을 마크다운으로 푼다', async () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '목표' }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'strong' }] }] }] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'h' }] }] }] }, { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'v' }] }] }] }] },
    ],
  }
  expect(adfToMarkdown(JSON.stringify(doc))).toBe('## 목표\n\n- **a**\n\n| h |\n| --- |\n| v |')
  expect(adfToMarkdown('{"a":1}')).toBe(null)
  expect(storageToMarkdown('<ul><li>a</li><li><a href="https://x.io">b</a></li></ul><table><tr><th>h</th></tr><tr><td>v</td></tr></table>')).toBe('- a\n- [b](https://x.io)\n\n| h |\n| --- |\n| v |')
})

test('커밋 메시지·글 속 경로·최신 것만', async () => {
  expect(commitMessageOf('git commit -F /tmp/commit-msg.txt')).toEqual({ file: '/tmp/commit-msg.txt' })
  expect(commitMessageOf('git commit -m "feat: a" -m "본문"')).toEqual({ text: 'feat: a\n\n본문' })
  expect(commitMessageOf("git commit -m \"$(cat <<'EOF'\nfix: b\n\n줄\nEOF\n)\"")).toEqual({ text: 'fix: b\n\n줄' })
  expect(commitMessageOf('git status')).toBe(null)
  expect(draftDocPathsOf('지시서 /tmp/s/specs/a.md, 초안 /tmp/pr-1.md, 문서 /repo/README.md')).toEqual(['/tmp/s/specs/a.md'])
  const d = (toolUseId: string, path: string) => ({ toolUseId, kind: 'markdown' as const, icon: '📝', label: '', path, file: path, title: '', body: '', at: 0 })
  expect(addDraft([d('1', '/tmp/a.md'), d('2', '/tmp/b.md')], d('3', '/tmp/a.md')).map(x => x.toolUseId)).toEqual(['2', '3'])
})

test('Claude 본문의 커밋 메시지·초안 코드 블록을 찾는다', async () => {
  const answer = [
    '커밋할 내용입니다.',
    '',
    '*inbound-rules* — `.claude/skills/x/hooks/` 아래 `register.tsx`, `table.tsx`, 새 파일 `header.tsx`',
    '',
    '```',
    'feat: 보드 머리글을 좁은 화면에 맞춘다',
    '',
    '- 버튼을 아래 줄로',
    '',
    'Co-Authored-By: Claude <noreply@anthropic.com>',
    '```',
    '',
    '*rms-server* — `a.java`',
    '```text',
    'fix(api): 고친다',
    '```',
    '',
    'PR 본문 초안:',
    '```markdown',
    '## 작업 내용',
    '- a',
    '```',
    '',
    '```ts',
    'const x = 1',
    '```',
    '',
    'Slack 회신 문안:',
    '> 안녕하세요',
    '> 반영했습니다',
  ].join('\n')
  const found = parseAnswerDrafts(answer)
  expect(found.map(d => d.label)).toEqual(['커밋 메시지', '커밋 메시지', 'PR 본문 초안', '메시지 초안'])
  expect(found[0]).toMatchObject({
    repo: 'inbound-rules',
    base: '.claude/skills/x/hooks/',
    files: [
      { path: 'register.tsx', isNew: false },
      { path: 'table.tsx', isNew: false },
      { path: 'header.tsx', isNew: true },
    ],
    title: 'feat: 보드 머리글을 좁은 화면에 맞춘다',
    body: '- 버튼을 아래 줄로',
    trailers: ['Co-Authored-By: Claude <noreply@anthropic.com>'],
  })
  expect(found[1]).toMatchObject({ repo: 'rms-server', files: [{ path: 'a.java', isNew: false }], title: 'fix(api): 고친다' })
  expect(found[3]?.body).toBe('안녕하세요\n반영했습니다')
  expect(parseAnswerDrafts('```bash\ngit commit -m "feat: x"\n```')).toEqual([])
})
