import { expect, test } from 'claude-code/testing'

import { draftsFromToolCall, expandShellVars, isUnresolvedPath, adfToMarkdown, addDraft, bashDrafts, blockedReason, callNeedsCard, classifyDraft, commitMessageOf, draftDocPathsOf, inputDraft, isWorkPath, mcpDraft, parseAnswerDrafts, storageToMarkdown } from '../hooks/drafts'

test('작업용 경로만 초안으로 본다', async () => {
  expect(isWorkPath('/private/tmp/claude-1/x/scratchpad/a.md')).toBe(true)
  expect(isWorkPath('/tmp/a.md')).toBe(true)
  expect(isWorkPath('/repo/specs/a.md')).toBe(true)
  expect(isWorkPath('/repo/README.md')).toBe(false)
  expect(isWorkPath('/repo/posts/2026-a.mdx')).toBe(false)
  expect(isWorkPath('/tmp/posts/x.mdx')).toBe(false)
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
  expect(commitMessageOf("git commit -q -F - <<'EOF'\nfix: 제목\n\n본문\nEOF")).toEqual({ text: 'fix: 제목\n\n본문' })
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

test('명령 속 초안: gh pr create·merge, Jira·Confluence 본문 파일, heredoc, dry-run 미리보기', async () => {
  const files: Record<string, string> = {
    '/tmp/pr-body.md': '## 작업 내용\n- a',
    '/tmp/jira-sync/desc.json': JSON.stringify({ fields: { summary: '제목', description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '본문' }] }] } } }),
    '/tmp/page.json': JSON.stringify({ title: '페이지', body: { storage: { value: '<h2>절</h2><p>문단</p>' } } }),
  }
  const read = async (p: string) => {
    const v = files[p]
    if (v === undefined) throw new Error('ENOENT')
    return v
  }
  const pr = await bashDrafts('gh pr create --base develop --title "feat: [IBS-1] 무엇" --body-file /tmp/pr-body.md', '', read, '/h')
  expect(pr[0]).toMatchObject({ kind: 'pr', label: 'PR 초안', title: 'feat: [IBS-1] 무엇', body: '## 작업 내용\n- a' })
  const merge = await bashDrafts('gh pr merge 12 --squash --subject "feat: 무엇 (#12)" --body "- 첫째\\n- 둘째"', '', read, '/h')
  expect(merge[0]).toMatchObject({ kind: 'commit', label: 'squash 커밋 메시지', title: 'feat: 무엇 (#12)', body: '- 첫째\n- 둘째' })
  const jira = await bashDrafts('curl -sS -X PUT -H "Content-Type: application/json" -d @/tmp/jira-sync/desc.json "$J/rest/api/3/issue/IBS-1"', '', read, '/h')
  expect(jira[0]).toMatchObject({ kind: 'jira', title: '제목', body: '본문' })
  const conf = await bashDrafts('curl -X PUT --data-binary @/tmp/page.json https://x.atlassian.net/wiki/api/v2/pages/1', '', read, '/h')
  expect(conf[0]).toMatchObject({ kind: 'confluence', title: '페이지', body: '## 절\n\n문단' })
  const missing = await bashDrafts('jq -n --rawfile b /tmp/none.html \'{}\' | curl -d @- https://x.atlassian.net/wiki/rest/api/content/1', '', read, '/h')
  expect(missing[0]?.body).toBe('파일을 읽지 못했습니다: /tmp/none.html')
  const heredoc = await bashDrafts("cat > /tmp/x/specs/a.md <<'EOF'\n[목표] 무엇\n- 일\nEOF", '', read, '/h')
  expect(heredoc[0]).toMatchObject({ kind: 'spec', label: '작업 지시서  a.md' })
  // 파일로 쓰는 heredoc 안의 예시 호출은 실제 전송이 아니므로 본문 카드를 만들지 않는다
  const example = await bashDrafts("cat > /tmp/t.test.tsx <<'EOF'\ncurl -X PUT --data @p.json https://x.atlassian.net/wiki/api/v2/pages/1\nEOF", '', read, '/h')
  expect(example.filter(d => d.label === '본문 초안')).toEqual([])
  const adf = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'QA 결과' }] }] })
  expect((await bashDrafts('python3 qa_comment.py spec.json --dry-run', adf, read, '/h'))[0]).toMatchObject({ label: 'Jira 댓글 초안 미리보기', body: 'QA 결과' })
  const blocks = JSON.stringify({ text: 't', blocks: [{ type: 'header', text: { type: 'plain_text', text: '매거진' } }, { type: 'section', text: { type: 'mrkdwn', text: '*요약*\n<https://x.io|논문>' } }, { type: 'divider' }] })
  expect((await bashDrafts('python3 notify.py --dry-run < issue.json', blocks, read, '/h'))[0]).toMatchObject({ kind: 'message', body: '## 매거진\n\n**요약**\n[논문](https://x.io)\n\n---' })
  expect(await bashDrafts('ls -la', '', read, '/h')).toEqual([])
})

test('MCP 도구 인자 속 초안', async () => {
  expect(mcpDraft('mcp__claude_ai_Atlassian__createJiraIssue', { summary: '[구현] 무엇', description: '## 목표\n- a' })).toMatchObject({ label: 'Jira 이슈 생성', title: '[구현] 무엇', body: '## 목표\n- a' })
  expect(mcpDraft('mcp__claude_ai_Atlassian__addCommentToJiraIssue', { issueIdOrKey: 'IBS-1', commentBody: '확인했습니다' })).toMatchObject({ label: 'Jira 댓글', repo: 'IBS-1', body: '확인했습니다' })
  expect(mcpDraft('mcp__claude_ai_Atlassian__updateConfluencePage', { title: 'p', body: '<h2>a</h2><p>b</p>' })?.body).toBe('## a\n\nb')
  expect(mcpDraft('mcp__claude_ai_Slack__slack_send_message_draft', { channel_id: 'C1', message: '회신 문안' })).toMatchObject({ label: 'Slack 초안', repo: 'C1', body: '회신 문안' })
  expect(mcpDraft('mcp__x__other', {})).toBe(null)
})

test('본문 속 변경안·갱신안·Jira 갱신안·코드 블록 없는 PR 본문·한 줄 회신 문안', async () => {
  const text = [
    '변경안입니다.',
    '| 위치 | 전 | 후 | 사유 |',
    '|---|---|---|---|',
    '| a.mdx:3 | 핵심은 | 요점은 | 과장 |',
    '',
    '규칙 갱신안:',
    '- 단어 추가: 핵심',
    '  - 예외: 코드',
    '',
    'Jira 갱신안:',
    '| 항목 | 지금 | 바꿀 내용 |',
    '|---|---|---|',
    '| 제목 | A | B |',
    '최종 본문 요약 한 줄',
    '',
    'PR 본문 초안 `feat: [IBS-1] 무엇`',
    '',
    '## 작업 내용',
    '- a',
    '## 테스트',
    '- b',
    '',
    '---',
    '',
    'Slack 회신 문구:',
    '> 삭제했습니다.',
  ].join('\n')
  const found = parseAnswerDrafts(text)
  expect(found.map(d => d.label)).toEqual(['변경안', '갱신안', 'Jira 갱신안', 'PR 본문 초안', '메시지 초안'])
  expect(found[0]?.changes).toEqual([{ where: 'a.mdx:3', before: '핵심은', after: '요점은', note: '과장' }])
  expect(found[1]?.body).toBe('- 단어 추가: 핵심\n  - 예외: 코드')
  expect(found[2]?.body).toContain('최종 본문 요약 한 줄')
  expect(found[3]).toMatchObject({ title: 'feat: [IBS-1] 무엇', body: '## 작업 내용\n- a\n## 테스트\n- b' })
  expect(found[4]?.body).toBe('삭제했습니다.')
})

test('보낸 메시지·막힌 사유·접힌 묶음을 펼칠지', async () => {
  expect(inputDraft('SendMessage', { to: 'worker-1', summary: '리뷰 지시', message: '## 할 일\n- 리뷰' })).toMatchObject({ icon: '📤', label: '보낸 메시지', repo: 'worker-1', title: '리뷰 지시' })
  expect(inputDraft('Read', {})).toBe(null)
  const sent = await bashDrafts('orca orchestration send --to dispatch:ctx_1 --subject "리뷰 반영" --body "1. 이름 바꾸기"', '', async () => '', '/h')
  expect(sent[0]).toMatchObject({ label: '보낸 지시', repo: 'dispatch:ctx_1', title: '리뷰 반영', body: '1. 이름 바꾸기' })
  expect(blockedReason(true, 'PreToolUse:Bash hook error: 차단 — main push 금지')).toContain('main push 금지')
  expect(blockedReason(true, 'exit 1: not found')).toBe('')
  expect(blockedReason(false, '차단')).toBe('')
  expect(callNeedsCard('Bash', { command: 'orca orchestration check' })).toBe(true)
  expect(callNeedsCard('Bash', { command: 'ls' })).toBe(false)
  expect(callNeedsCard('Read', { file_path: '/tmp/x/pr-IBS-1.md' })).toBe(true)
  expect(callNeedsCard('Read', { file_path: '/repo/src/a.ts' })).toBe(false)
  expect(callNeedsCard('Bash', { command: 'python3 x.py' }, /x\.py/)).toBe(true)
})

test('명령 안에서 정한 셸 변수를 경로에 풀어 넣는다', async () => {
  expect(expandShellVars('D=/tmp/s\ngit commit -F $D/commit.txt')).toBe('D=/tmp/s\ngit commit -F /tmp/s/commit.txt')
  expect(expandShellVars('export B="/tmp/a b"; cat ${B}/x')).toBe('export B="/tmp/a b"; cat /tmp/a b/x')
  expect(expandShellVars('git commit -F $UNSET/x')).toBe('git commit -F $UNSET/x')
  expect(expandShellVars('X=$(pwd)\ncat $X/a')).toBe('X=$(pwd)\ncat $X/a')
  // 뒤에 나온 heredoc 속 Python 대입(D=sys.argv[1])은 셸 변수로 보지 않는다
  expect(expandShellVars("D=/tmp/s\npython3 - <<'EOF'\nD=sys.argv[1]\nEOF\ncurl -d @$D/a.json")).toContain('curl -d @/tmp/s/a.json')
  // 여러 줄 따옴표 값(변수에 담은 커밋 메시지)도 끝까지 풀어 넣는다. 괄호가 있어도 따옴표 안이면 값이다
  const multi = expandShellVars('M="fix: 제목 (#1)\n\nCo-Authored-By: A <a@x>"\ngit commit -q -m "$M"')
  expect(commitMessageOf(multi)?.text).toBe('fix: 제목 (#1)\n\nCo-Authored-By: A <a@x>')
})

test('git commit -F $D/... 도 명령 안의 변수를 풀어 커밋 메시지 파일을 읽는다', async () => {
  const files: Record<string, string> = { '/tmp/s/c.txt': 'fix: 제목\n\n본문' }
  const read = async (p: string) => {
    const v = files[p]
    if (v === undefined) throw new Error('ENOENT')
    return v
  }
  const found = await draftsFromToolCall({ tool: 'Bash', command: 'D=/tmp/s\ngit commit -q -F $D/c.txt' }, read, '/home/u')
  expect(found[0]).toMatchObject({ kind: 'commit', title: 'fix: 제목' })
})

test('풀리지 않은 변수·말줄임이 남은 경로는 카드로 만들지 않는다', async () => {
  expect(isUnresolvedPath('$D/c.txt')).toBe(true)
  expect(isUnresolvedPath('sys.argv[1]/a.json')).toBe(true)
  expect(isUnresolvedPath('/tmp/s/…')).toBe(true)
  expect(isUnresolvedPath('/tmp/s/commit-1.txt')).toBe(false)
  const read = async () => { throw new Error('ENOENT') }
  expect(await draftsFromToolCall({ tool: 'Bash', command: "python3 - <<'EOF'\n# git commit -F $D/… 도 읽는다\nEOF" }, read, '/home/u')).toEqual([])
})
