// 초안 카드(작업 지시서·커밋 메시지·Jira·Confluence·메시지 초안·그 밖 마크다운): 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import { CardRule, Markdown } from './markdown'
import { LedgerRows, isLedgerHeader, parseLedgerTable } from './rulesync'
import type { LedgerRow } from './rulesync'
import type { Ui } from './table'

export type DraftKind = 'spec' | 'commit' | 'jira' | 'confluence' | 'message' | 'markdown'

/** 카드로 그릴 초안 한 건. */
export type DraftDoc = {
  /** 그 초안을 본 실행 기록의 tool_use_id */
  toolUseId: string
  /** worker 보고에서 찾은 초안이면 그 메시지 id */
  reportId?: string
  kind: DraftKind
  icon: string
  label: string
  path: string
  file: string
  /** 굵게 보일 제목 줄(커밋 메시지 첫 줄 등) */
  title: string
  /** 마크다운 본문 앞부분 */
  body: string
  /** 경로만 알고 파일을 읽지 못함 */
  missing?: boolean
  at: number
}

const BODY_LINES = 2000
const BODY_CHARS = 400000
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const fileOf = (path: string) => path.split('/').pop() ?? path

/** 작업용 경로(임시·scratchpad·specs)인지. 레포 문서·규칙·소스·글 원고(`*.mdx`)는 카드로 그리지 않는다. */
export function isWorkPath(path: string): boolean {
  if (/\.mdx$/i.test(path)) return false
  return /^(\/private)?\/tmp\//.test(path) || /(^|\/)(tmp|scratchpad|specs|jira-sync)\//.test(path)
}

// ---------------------------------------------------------------- 변환

type AdfNode = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type?: string; attrs?: Record<string, unknown> }[]; content?: AdfNode[] }

function adfInline(nodes: AdfNode[] = []): string {
  return nodes
    .map(n => {
      if (n.type === 'hardBreak') return '\n'
      if (n.type === 'mention') return `@${String(n.attrs?.text ?? '').replace(/^@/, '')}`
      if (n.type === 'inlineCard') return String(n.attrs?.url ?? '')
      if (n.type === 'emoji') return String(n.attrs?.text ?? n.attrs?.shortName ?? '')
      if (n.type !== 'text') return adfInline(n.content)
      let t = n.text ?? ''
      for (const m of n.marks ?? []) {
        if (m.type === 'strong') t = `**${t}**`
        else if (m.type === 'code') t = `\`${t}\``
        else if (m.type === 'link') t = `[${t}](${String(m.attrs?.href ?? '')})`
      }
      return t
    })
    .join('')
}

function adfBlocks(nodes: AdfNode[] = [], depth = 0): string[] {
  const out: string[] = []
  for (const n of nodes) {
    const pad = '  '.repeat(depth)
    switch (n.type) {
      case 'paragraph':
        out.push(adfInline(n.content), '')
        break
      case 'heading':
        out.push(`${'#'.repeat(Math.min(3, Number(n.attrs?.level ?? 2)))} ${adfInline(n.content)}`, '')
        break
      case 'bulletList':
      case 'orderedList':
        ;(n.content ?? []).forEach((item, i) => {
          const [first, ...rest] = item.content ?? []
          const mark = n.type === 'orderedList' ? `${i + 1}.` : '-'
          out.push(`${pad}${mark} ${first ? adfInline(first.content) : ''}`)
          for (const sub of rest) out.push(...adfBlocks([sub], depth + 1).filter(l => l !== ''))
        })
        if (depth === 0) out.push('')
        break
      case 'codeBlock':
        out.push('```', adfInline(n.content), '```', '')
        break
      case 'rule':
        out.push('---', '')
        break
      case 'blockquote':
      case 'panel':
        out.push(...adfBlocks(n.content).filter(l => l !== '').map(l => `> ${l}`), '')
        break
      case 'table': {
        const rows = (n.content ?? []).map(r => (r.content ?? []).map(c => adfBlocks(c.content).filter(Boolean).join(' ').replace(/\|/g, '/')))
        if (rows.length > 0) {
          const width = Math.max(...rows.map(r => r.length))
          const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`
          out.push(line(rows[0] ?? []), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line), '')
        }
        break
      }
      default:
        if (n.content) out.push(...adfBlocks(n.content, depth))
    }
  }
  return out
}

/** Jira ADF(type: doc)를 마크다운으로 푼다. ADF 가 아니면 null. 댓글 본문(`{ body: doc }`)도 받는다. */
export function adfToMarkdown(json: string): string | null {
  let doc: unknown
  try {
    doc = JSON.parse(json)
  } catch {
    return null
  }
  const find = (v: unknown): AdfNode | null => {
    if (!v || typeof v !== 'object') return null
    const o = v as AdfNode & Record<string, unknown>
    if (o.type === 'doc' && Array.isArray(o.content)) return o
    for (const key of ['body', 'description', 'fields']) {
      const hit = find(o[key])
      if (hit) return hit
    }
    return null
  }
  const root = find(doc)
  return root ? adfBlocks(root.content).join('\n').replace(/\n{3,}/g, '\n\n').trim() : null
}

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** Confluence storage HTML 을 마크다운으로 가볍게 푼다(헤딩·문단·목록·표·링크·굵게·코드). */
export function storageToMarkdown(html: string): string {
  let s = html.replace(/\r/g, '')
  s = s.replace(/<ac:structured-macro[^>]*ac:name="code"[^>]*>[\s\S]*?<!\[CDATA\[([\s\S]*?)\]\]>[\s\S]*?<\/ac:structured-macro>/g, (_, code: string) => `\n\`\`\`\n${code}\n\`\`\`\n`)
  s = s.replace(/<table[^>]*>([\s\S]*?)<\/table>/g, (_, body: string) => {
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(r => [...(r[1] ?? '').matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(c => decode((c[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).replace(/\|/g, '/')))
    if (rows.length === 0) return ''
    const width = Math.max(...rows.map(r => r.length))
    const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`
    return `\n${[line(rows[0] ?? []), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n')}\n`
  })
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_, l: string, t: string) => `\n${'#'.repeat(Math.min(3, Number(l)))} ${t}\n`)
  s = s.replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href: string, t: string) => `[${t}](${href})`)
  s = s.replace(/<(strong|b)>([\s\S]*?)<\/\1>/g, '**$2**').replace(/<code>([\s\S]*?)<\/code>/g, '`$1`')
  s = s.replace(/<li[^>]*>/g, '\n- ').replace(/<\/li>/g, '')
  s = s.replace(/<br\s*\/?>/g, '\n').replace(/<\/?(p|div|ul|ol)[^>]*>/g, '\n').replace(/<hr\s*\/?>/g, '\n---\n')
  s = s.replace(/<[^>]+>/g, '')
  return decode(s).split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** 명령에 붙은 첫 heredoc 본문. 없으면 null */
function heredocText(command: string): string | null {
  const m = command.match(/<<-?\s*['"]?(\w+)['"]?\n([\s\S]*?)\n\s*\1\b/)
  return m ? (m[2] ?? '') : null
}

/** git commit 명령에서 메시지 파일(-F)이나 메시지 글(-m, heredoc)을 뽑는다. 커밋이 아니면 null. */
export function commitMessageOf(command: string): { file?: string; text?: string } | null {
  if (!/\bgit\b[^\n]*\bcommit\b/.test(command)) return null
  const file = command.match(/\bcommit\b[^\n]*?(?:-F|--file)[=\s]+["']?([^\s"']+)/)?.[1]
  // -F - 는 표준입력(heredoc)으로 받은 메시지다
  if (file && file !== '-') return { file }
  const heredoc = heredocText(command)
  if (heredoc !== null) return { text: heredoc }
  const ms = [...command.matchAll(/(?:-m|--message)[=\s]+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g)].map(m => (m[1] ?? m[2] ?? '').replace(/\\"/g, '"'))
  return ms.length > 0 ? { text: ms.join('\n\n') } : null
}

// ---------------------------------------------------------------- 판별

const KIND: Record<DraftKind, { icon: string; label: string }> = {
  spec: { icon: '📋', label: '작업 지시서' },
  commit: { icon: '✍️', label: '커밋 메시지' },
  jira: { icon: '🏷️', label: 'Jira 본문 초안' },
  confluence: { icon: '📄', label: 'Confluence 초안' },
  message: { icon: '💬', label: '메시지 초안' },
  markdown: { icon: '📝', label: '' },
}

/**
 * 경로·내용으로 초안 종류를 정하고 카드에 그릴 제목·본문을 만든다. 작업용 경로가 아니거나 해당 없으면 null.
 *
 * @param force 종류를 이미 알 때(커밋 메시지 파일 등)
 */
export function classifyDraft(path: string, text: string, force?: DraftKind): Omit<DraftDoc, 'toolUseId' | 'at'> | null {
  const file = fileOf(path)
  let kind: DraftKind | null = force ?? null
  let body = text
  if (!kind) {
    if (!isWorkPath(path)) return null
    if (/(^|\/)pr-[^/]*\.md$/i.test(path)) return null
    const adf = /\.json$/i.test(path) || /jira-sync\//.test(path) ? adfToMarkdown(text) : null
    if (adf !== null) {
      kind = 'jira'
      body = adf
    } else if (/(^|\/)specs\/[^/]*\.md$|-spec\.md$/i.test(path) || /^\s*\[(목표|대상|할 일)\]/m.test(text)) kind = 'spec'
    else if (/(^|\/)commit-[^/]*\.(md|txt)$/i.test(path)) kind = 'commit'
    else if (/\.(html?|xml|storage)$/i.test(path) || (/<(h[1-6]|p|table|ac:[\w-]+)[\s>]/.test(text) && !/\.md$/i.test(path))) {
      kind = 'confluence'
      body = storageToMarkdown(text)
    } else if (/(^|\/)(slack-[^/]*|[^/]*-draft|draft[^/]*)\.md$/i.test(path)) kind = 'message'
    else if (/\.md$/i.test(path)) kind = 'markdown'
  }
  if (!kind) return null
  if (force === 'confluence' && /<(h[1-6]|p|table|ul|ol)[\s>]/.test(body)) body = storageToMarkdown(body)
  let title = ''
  if (kind === 'commit') {
    const [first = '', ...rest] = body.replace(/^\s+/, '').split('\n')
    title = first.trim()
    body = rest.join('\n').replace(/^\s*\n/, '')
  }
  const k = KIND[kind]
  const label = kind === 'jira' && /comment|댓글/i.test(path) ? 'Jira 댓글 초안' : k.label
  return { kind, icon: k.icon, label, path, file, title: clip(title, 2000), body: clip(body.split('\n').slice(0, BODY_LINES).join('\n'), BODY_CHARS) }
}

/** 글에 나온 작업용 경로의 초안 파일(.md·.json·.html·.txt). PR 초안(pr-*.md)은 뺀다. */
export function draftDocPathsOf(text: string): string[] {
  const found = [...text.matchAll(/(?:~|\/)[^\s'"`()<>,]*\.(?:md|json|html?|txt)\b/g)].map(m => m[0])
  return [...new Set(found)].filter(p => isWorkPath(p) && !/(^|\/)pr-[^/]*\.md$/i.test(p))
}

/** 같은 파일은 가장 최근 것만 남기고 새 초안을 더한다. */
export function addDraft(list: DraftDoc[], one: DraftDoc, keep = 20): DraftDoc[] {
  return [...list.filter(o => o.path !== one.path || (one.path === '' && o.toolUseId !== one.toolUseId)), one].slice(-keep)
}

// ---------------------------------------------------------------- 카드

export function DraftCard({ ui, d, width = 80 }: { ui: Ui; d: Omit<DraftDoc, 'toolUseId' | 'at'>; width?: number }) {
  const { Box, Text } = ui
  // 예전에 저장된, 풀리지 않은 경로의 '못 읽음' 카드는 그리지 않는다
  if (d.missing && isUnresolvedPath(d.path)) return null
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={d.missing ? 'inactive' : 'claude'} paddingX={1} marginTop={1}>
      <Text bold>{`${d.icon} ${[d.label, d.file].filter(Boolean).join('  ')}`}</Text>
      <CardRule ui={ui} width={width - 4} />
      {d.title && (
        <Text bold wrap="wrap">
          {d.title}
        </Text>
      )}
      {d.missing ? (
        <Text color="subtle" wrap="wrap">{`파일을 읽지 못했습니다: ${d.path}`}</Text>
      ) : (
        d.body.trim() ? <Markdown ui={ui} text={d.body} width={width - 4} /> : null
      )}
    </Box>
  )
}

/** 풀리지 않은 셸 변수·코드 조각이 남은 경로(글 속에 적힌 명령 예시 등). 이런 경로는 카드로 만들지 않는다. */
export function isUnresolvedPath(path: string): boolean {
  return /\$|[()[\]{}]|…|\.\.\.$/.test(path)
}

/** 경로의 초안 파일을 읽어 카드 내용을 만든다. 읽지 못하면 경로만 남긴다. 해당 없는 파일이면 null. */
export async function loadDraftDoc(read: (path: string) => Promise<string>, home: string, path: string, force?: DraftKind): Promise<Omit<DraftDoc, 'toolUseId' | 'at'> | null> {
  if (isUnresolvedPath(path)) return null
  const full = path.startsWith('~/') ? `${home}${path.slice(1)}` : path
  try {
    return classifyDraft(full, await read(full), force)
  } catch {
    const kind = force ?? 'markdown'
    return { kind, icon: KIND[kind].icon, label: KIND[kind].label, path: full, file: fileOf(full), title: '', body: '', missing: true }
  }
}

type Reader = (path: string) => Promise<string>

/** 도구 실행 한 건에서 카드로 그릴 초안을 찾는다: Write·Read 한 파일, git commit 의 메시지(-F 파일·-m·heredoc). */
export async function draftsFromToolCall(call: { tool: string; file_path?: unknown; content?: unknown; command?: unknown; readText?: string }, read: Reader, home: string): Promise<Omit<DraftDoc, 'toolUseId' | 'at'>[]> {
  const path = typeof call.file_path === 'string' ? call.file_path : ''
  if (call.tool === 'Write' && path && typeof call.content === 'string') return [classifyDraft(path, call.content)].filter(isDoc)
  if (call.tool === 'Read' && path && typeof call.readText === 'string') return [classifyDraft(path, call.readText)].filter(isDoc)
  // 초안 파일을 고치면 고친 뒤 내용으로 카드를 다시 만든다(같은 파일은 최신 것만 남는다)
  if ((call.tool === 'Edit' || call.tool === 'MultiEdit') && path && isWorkPath(path)) {
    try {
      return [classifyDraft(path, await read(path))].filter(isDoc)
    } catch {
      return []
    }
  }
  if (call.tool === 'Bash' && typeof call.command === 'string') {
    const msg = commitMessageOf(expandShellVars(call.command))
    if (msg?.file) return [await loadDraftDoc(read, home, msg.file, 'commit')].filter(isDoc)
    if (msg?.text) return [classifyDraft('', msg.text, 'commit')].filter(isDoc)
  }
  return []
}

/** 글(받은 메시지·worker 보고)에 나온 작업용 경로의 초안 파일을 읽는다. */
export async function draftsFromText(text: string, read: Reader, home: string, limit = 2): Promise<Omit<DraftDoc, 'toolUseId' | 'at'>[]> {
  const docs = await Promise.all(draftDocPathsOf(text).slice(0, limit).map(p => loadDraftDoc(read, home, p)))
  return docs.filter(isDoc)
}

const isDoc = <T,>(d: T | null): d is T => d !== null

// ---------------------------------------------------------------- Claude 본문 속 초안

/** Claude 본문의 코드 블록·인용에서 찾은 초안 한 건. */
export type AnswerDraft = {
  kind: DraftKind | 'pr' | 'ledger' | 'change'
  icon: string
  label: string
  /** 앞 줄의 `*레포*` */
  repo: string
  /** 앞 줄의 경로(`… 아래`) */
  base: string
  files: { path: string; isNew: boolean }[]
  title: string
  body: string
  /** 커밋 메시지의 Co-Authored-By 줄들 */
  trailers: string[]
  /** rule-sync 대응표 행(대응표일 때) */
  rows?: LedgerRow[]
  /** 전 → 후 변경안(변경안일 때) */
  changes?: ChangeRow[]
}

/** 변경안 한 건: 위치·전·후(·사유) */
export type ChangeRow = { where: string; before: string; after: string; note: string }

const MESSAGE_CONTEXT = /slack|슬랙|메일|mail|답장|회신|공지|메시지\s*(초안|문안)|문안/i
const EMPTY_DRAFT: AnswerDraft = { kind: 'markdown', icon: '📝', label: '', repo: '', base: '', files: [], title: '', body: '', trailers: [] }

const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map(c => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n').trim())

/** 머리 줄에 '전'·'후'(또는 before·after) 열이 있는 표인지 */
export function isChangeHeader(line: string): boolean {
  if (!/^\s*\|/.test(line)) return false
  const cells = tableCells(line)
  return cells.some(c => /^(전|before|현재|기존)$/i.test(c)) && cells.some(c => /^(후|after|변경|수정)$/i.test(c))
}

/** 변경안 표(위치·전·후·사유)를 읽는다. 열은 머리 줄 이름으로 찾는다. */
export function parseChangeTable(text: string): ChangeRow[] {
  const lines = text.split('\n')
  const at = lines.findIndex(isChangeHeader)
  if (at < 0) return []
  const head = tableCells(lines[at] ?? '')
  const col = (re: RegExp) => head.findIndex(c => re.test(c))
  const ci = { before: col(/^(전|before|현재|기존)$/i), after: col(/^(후|after|변경|수정)$/i), note: col(/사유|이유|근거|비고|note/i), where: col(/위치|파일|글|줄|where|file/i) }
  const rows: ChangeRow[] = []
  for (const line of lines.slice(at + 1)) {
    if (!/^\s*\|/.test(line)) break
    if (/^\s*\|[\s:|-]+\|?\s*$/.test(line)) continue
    const c = tableCells(line)
    rows.push({ where: ci.where >= 0 ? c[ci.where] ?? '' : '', before: c[ci.before] ?? '', after: c[ci.after] ?? '', note: ci.note >= 0 ? c[ci.note] ?? '' : '' })
  }
  return rows
}

const COMMIT_TITLE = /^(feat|fix|refactor|docs|test|chore|adjust|modify|config|remove|rename|hotfix|style|perf|build|ci)(\([^)]*\))?!?:\s/i
const DRAFT_LANG = /^(|text|txt|md|markdown|json|html|xml)$/i

/** 코드 블록 앞 줄들에서 레포·경로·파일 목록을 읽는다(`*레포* — 경로 아래 `a`, 새 파일 `b``). */
function filesOf(context: string): { repo: string; base: string; files: { path: string; isNew: boolean }[] } {
  const repo = context.match(/(?:^|\s)\*{1,2}([\w.-]+)\*{1,2}/)?.[1] ?? ''
  const base = context.match(/[—-]\s*`?([^`\s]+\/)`?\s*아래/)?.[1] ?? ''
  const files: { path: string; isNew: boolean }[] = []
  let isNew = false
  for (const m of context.matchAll(/새\s*파일|`([^`]+)`/g)) {
    if (!m[1]) {
      isNew = true
      continue
    }
    if (m[1] === base) continue
    files.push({ path: m[1], isNew })
  }
  return { repo, base, files }
}

/** 앞 줄의 낱말과 내용으로 커밋이 아닌 초안의 종류를 정한다. 초안이 아니면 null. */
function draftKindOf(context: string, lang: string, body: string): Pick<AnswerDraft, 'kind' | 'icon' | 'label'> | null {
  if (/json/i.test(lang) || body.trim().startsWith('{')) return adfToMarkdown(body) !== null ? { kind: 'jira', icon: '🏷️', label: /댓글|comment/i.test(context) ? 'Jira 댓글 초안' : 'Jira 본문 초안' } : null
  if (/html|xml/i.test(lang) || /<(h[1-6]|p|table)[\s>]/.test(body)) return { kind: 'confluence', icon: '📄', label: 'Confluence 초안' }
  if (/PR\s*(본문|body|설명)|pull request/i.test(context)) return { kind: 'pr', icon: '📝', label: 'PR 본문 초안' }
  if (/jira|티켓\s*(본문|댓글)/i.test(context)) return { kind: 'jira', icon: '🏷️', label: /댓글/.test(context) ? 'Jira 댓글 초안' : 'Jira 본문 초안' }
  if (/confluence|위키|컨플/i.test(context)) return { kind: 'confluence', icon: '📄', label: 'Confluence 초안' }
  if (MESSAGE_CONTEXT.test(context)) return { kind: 'message', icon: '💬', label: '메시지 초안' }
  if ((body.match(/^##\s+\S/gm) ?? []).length >= 2) return { kind: 'markdown', icon: '📝', label: '초안' }
  return null
}

/**
 * Claude 본문에서 커밋 메시지·초안으로 보이는 코드 블록(과 문안 인용)을 찾는다.
 *
 * <p>커밋 메시지는 첫 줄이 `feat: …`·`fix(x): …` 같은 형식이거나 `Co-Authored-By:` 줄이 있는 블록이다.
 * 바로 앞 문단의 `*레포* — 경로 아래 `a`, 새 파일 `b`` 를 그 카드의 레포·파일 목록으로 읽는다.
 */
export function parseAnswerDrafts(text: string): AnswerDraft[] {
  const lines = text.replace(/\r/g, '').split('\n')
  const out: AnswerDraft[] = []
  const contextBefore = (i: number) => {
    const ctx: string[] = []
    for (let k = i - 1; k >= 0 && ctx.length < 3; k--) {
      const l = lines[k] ?? ''
      if (/^\s*```/.test(l)) break
      if (l.trim()) ctx.unshift(l)
      else if (ctx.length > 0) break
    }
    return ctx.join('\n')
  }
  for (let i = 0; i < lines.length; i++) {
    // 전·후 열이 있는 표는 변경안 카드로(건마다 세로)
    if (isChangeHeader(lines[i] ?? '')) {
      const table: string[] = []
      for (; i < lines.length && /^\s*\|/.test(lines[i] ?? ''); i++) table.push(lines[i] ?? '')
      i--
      const changes = parseChangeTable(table.join('\n'))
      if (changes.length > 0) out.push({ ...EMPTY_DRAFT, kind: 'change', icon: '✏️', label: '변경안', changes })
      continue
    }
    // 앞 줄이 Jira 갱신안·본문이면 그 표와 뒤 문단을 Jira 초안 카드로
    if (/^\s*\|/.test(lines[i] ?? '') && !/^\s*\|/.test(lines[i - 1] ?? '') && /jira\s*(갱신안|본문|제목)|갱신안.*jira/i.test(contextBefore(i))) {
      const block: string[] = []
      for (; i < lines.length && /^\s*\|/.test(lines[i] ?? ''); i++) block.push(lines[i] ?? '')
      for (; i < lines.length && (lines[i] ?? '').trim() && !/^\s*(```|#)/.test(lines[i] ?? ''); i++) block.push(lines[i] ?? '')
      i--
      out.push({ ...EMPTY_DRAFT, kind: 'jira', icon: '🏷️', label: 'Jira 갱신안', body: block.join('\n') })
      continue
    }
    // 코드 블록 없이 쓴 PR 본문: 'PR 본문'·'PR 초안' 줄 뒤에 ## 헤딩이 이어지면 다음 구분선(---)이나 끝까지
    if (/PR\s*(본문|초안|body)/i.test(lines[i] ?? '') && !/^\s*```/.test(lines[i] ?? '')) {
      let k = i + 1
      while (k < lines.length && !(lines[k] ?? '').trim()) k++
      if (/^#{2,3}\s+\S/.test(lines[k] ?? '')) {
        const block: string[] = []
        for (; k < lines.length && !/^\s*(---|\*\*\*)\s*$/.test(lines[k] ?? '') && !/^\s*```/.test(lines[k] ?? ''); k++) block.push(lines[k] ?? '')
        if ((block.join('\n').match(/^#{2,3}\s+\S/gm) ?? []).length >= 2) {
          const title = (lines[i] ?? '').match(/[`"“]([^`"”]+)[`"”]/)?.[1] ?? ''
          out.push({ ...EMPTY_DRAFT, kind: 'pr', icon: '📝', label: 'PR 본문 초안', title, body: block.join('\n').trim() })
          i = k - 1
          continue
        }
      }
    }
    // '갱신안' 줄 뒤의 목록은 갱신안 카드로
    if (/갱신안|변경안|수정안/.test(lines[i] ?? '') && !/^\s*[|>`]/.test(lines[i] ?? '')) {
      let k = i + 1
      while (k < lines.length && !(lines[k] ?? '').trim()) k++
      if (/^\s*(?:[-*+]|\d+[.)])\s+\S/.test(lines[k] ?? '')) {
        const block: string[] = []
        for (; k < lines.length && ((lines[k] ?? '').trim() === '' ? /^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[k + 1] ?? '') : /^\s*((?:[-*+]|\d+[.)])\s+|\s{2,}\S)/.test(lines[k] ?? '')); k++) block.push(lines[k] ?? '')
        out.push({ ...EMPTY_DRAFT, kind: 'markdown', icon: '📝', label: '갱신안', body: block.join('\n') })
        i = k - 1
        continue
      }
    }
    // 처리·근거 열이 있는 마크다운 표는 rule-sync 대응표 카드로
    if (isLedgerHeader(lines[i] ?? '')) {
      const table: string[] = []
      for (; i < lines.length && /^\s*\|/.test(lines[i] ?? ''); i++) table.push(lines[i] ?? '')
      i--
      const rows = parseLedgerTable(table.join('\n'))
      if (rows.length > 0) out.push({ kind: 'ledger', icon: '✍️', label: 'rule-sync 대응표', repo: '', base: '', files: [], title: '', body: '', trailers: [], rows })
      continue
    }
    const open = (lines[i] ?? '').match(/^\s*```\s*([\w-]*)\s*$/)
    const quote = /^\s*>\s?/.test(lines[i] ?? '') && !/^\s*>\s?/.test(lines[i - 1] ?? '')
    if (!open && !quote) continue
    const start = i
    const body: string[] = []
    if (open) {
      for (i++; i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? ''); i++) body.push(lines[i] ?? '')
    } else {
      for (; i < lines.length && /^\s*>\s?/.test(lines[i] ?? ''); i++) body.push((lines[i] ?? '').replace(/^\s*>\s?/, ''))
      i--
      // 인용은 두 줄 이상이거나, 앞 줄이 문안(Slack·회신·메일 등)을 가리킬 때만
      if (body.length < 2 && !MESSAGE_CONTEXT.test(contextBefore(start))) continue
    }
    const lang = open?.[1] ?? ''
    if (open && !DRAFT_LANG.test(lang)) continue
    const context = contextBefore(start)
    const src = body.join('\n').replace(/^\s*\n/, '')
    const first = src.split('\n')[0]?.trim() ?? ''
    const isCommit = open && (COMMIT_TITLE.test(first) || /^Co-Authored-By:/im.test(src))
    if (isCommit) {
      const [title = '', ...rest] = src.split('\n')
      const trailers = rest.filter(l => /^\s*Co-Authored-By:/i.test(l)).map(l => l.trim())
      const bodyText = rest.filter(l => !/^\s*Co-Authored-By:/i.test(l)).join('\n').trim()
      out.push({ kind: 'commit', icon: '✍️', label: '커밋 메시지', ...filesOf(context), title: title.trim(), body: bodyText, trailers })
      continue
    }
    const kind = draftKindOf(context, lang, src)
    if (!kind) continue
    const md = kind.kind === 'jira' && src.trim().startsWith('{') ? adfToMarkdown(src) ?? src : kind.kind === 'confluence' && /</.test(src) ? storageToMarkdown(src) : src
    out.push({ ...kind, repo: '', base: '', files: [], title: '', body: md, trailers: [] })
  }
  return out
}

export function AnswerDraftCard({ ui, d, width = 80 }: { ui: Ui; d: AnswerDraft; width?: number }) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1} marginTop={1}>
      <Text bold>{`${d.icon} ${[d.label, d.repo, d.rows ? `${d.rows.length}건` : '', d.changes ? `${d.changes.length}건` : ''].filter(Boolean).join('  ')}`}</Text>
      <CardRule ui={ui} width={width - 4} />
      {d.base && (
        <Text color="subtle" wrap="wrap">
          {d.base}
        </Text>
      )}
      {d.files.map(f => (
        <Text key={f.path} wrap="wrap" color={f.isNew ? 'success' : undefined}>
          {`  ${f.isNew ? '🆕' : '-'} ${f.path}`}
        </Text>
      ))}
      {d.title && (
        <Text bold wrap="wrap">
          {d.title}
        </Text>
      )}
      {d.body.trim() ? <Markdown ui={ui} text={d.body} width={width - 4} /> : null}
      {d.rows && d.rows.length > 0 ? <LedgerRows ui={ui} rows={d.rows} width={width - 4} /> : null}
      {d.changes && d.changes.length > 0 ? <ChangeRows ui={ui} rows={d.changes} /> : null}
      {d.trailers.map(t => (
        <Text key={t} color="inactive" wrap="wrap">
          {t}
        </Text>
      ))}
    </Box>
  )
}

/** 변경안을 건마다 세로로: 위치(·사유) 머리, 전·후 줄 */
export function ChangeRows({ ui, rows }: { ui: Ui; rows: ChangeRow[] }) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" gap={1}>
      {rows.map((r, i) => (
        <Box key={String(i)} flexDirection="column">
          {(r.where || r.note) && <Text bold color="claude" wrap="wrap">{[r.where, r.note].filter(Boolean).join('  ')}</Text>}
          <Text color="error" wrap="wrap">{`전  ${r.before}`}</Text>
          <Text color="success" wrap="wrap">{`후  ${r.after}`}</Text>
        </Box>
      ))}
    </Box>
  )
}

// ---------------------------------------------------------------- 명령·도구 인자 속 초안

/** Slack 블록(JSON)을 마크다운으로 푼다: header·section·context·divider·fields. Slack 블록이 아니면 null. */
export function slackBlocksToMarkdown(json: string): string | null {
  let v: unknown
  try {
    v = JSON.parse(json)
  } catch {
    return null
  }
  const o = v as { blocks?: unknown; text?: unknown }
  const blocks = Array.isArray(v) ? v : Array.isArray(o?.blocks) ? (o.blocks as unknown[]) : null
  if (!blocks) return null
  const mrkdwn = (t: string) =>
    t
      .replace(/<([^|>]+)\|([^>]+)>/g, '[$2]($1)')
      .replace(/<(https?:[^>]+)>/g, '$1')
      .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1**$2**')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
  const out: string[] = []
  for (const b of blocks as { type?: string; text?: { text?: string }; elements?: { text?: string }[]; fields?: { text?: string }[] }[]) {
    if (b.type === 'header') out.push(`## ${b.text?.text ?? ''}`, '')
    else if (b.type === 'section') {
      if (b.text?.text) out.push(mrkdwn(b.text.text), '')
      for (const f of b.fields ?? []) out.push(`- ${mrkdwn(f.text ?? '')}`)
    } else if (b.type === 'context') out.push(`> ${(b.elements ?? []).map(e => mrkdwn(e.text ?? '')).join(' ')}`, '')
    else if (b.type === 'divider') out.push('---', '')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** 명령줄에서 옵션 값 하나(따옴표 처리) */
function optionOf(command: string, names: string[]): string | null {
  for (const name of names) {
    const m = command.match(new RegExp(`${name}(?:=|\\s+)(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)'|(\\S+))`))
    if (m) return (m[1] ?? m[2] ?? m[3] ?? '').replace(/\\"/g, '"').replace(/\\n/g, '\n')
  }
  return null
}

/** 본문 파일·JSON 을 Jira(ADF)·Confluence(storage)·Slack 블록·마크다운 가운데 맞는 것으로 풀어 카드 내용으로 */
function bodyDraft(text: string, hint: string): Pick<AnswerDraft, 'kind' | 'icon' | 'label' | 'body' | 'title'> {
  const adf = adfToMarkdown(text)
  if (adf !== null) return { kind: 'jira', icon: '🏷️', label: /comment|댓글/i.test(hint) ? 'Jira 댓글 초안' : 'Jira 본문 초안', body: adf, title: jsonTitle(text) }
  const slack = slackBlocksToMarkdown(text)
  if (slack !== null) return { kind: 'message', icon: '💬', label: '메시지 초안', body: slack, title: '' }
  let storage = ''
  try {
    const o = JSON.parse(text) as { title?: string; body?: { storage?: { value?: string }; value?: string } }
    storage = o.body?.storage?.value ?? o.body?.value ?? ''
    if (storage) return { kind: 'confluence', icon: '📄', label: 'Confluence 초안', body: storageToMarkdown(storage), title: o.title ?? '' }
  } catch {
    storage = ''
  }
  if (/<(h[1-6]|p|table|ul|ac:[\w-]+)[\s>]/.test(text)) return { kind: 'confluence', icon: '📄', label: 'Confluence 초안', body: storageToMarkdown(text), title: '' }
  return { kind: 'markdown', icon: '📝', label: '본문 초안', body: text, title: '' }
}

function jsonTitle(text: string): string {
  try {
    const o = JSON.parse(text) as { fields?: { summary?: string }; summary?: string; title?: string }
    return o.fields?.summary ?? o.summary ?? o.title ?? ''
  } catch {
    return ''
  }
}

/**
 * Bash 명령(과 출력)에서 사람이 확인할 초안을 찾는다.
 *
 * <ul>
 *   <li>`gh pr create` 의 제목·본문(`--body-file` 파일 또는 `--body`)</li>
 *   <li>`gh pr merge` 의 squash 제목·본문(`--subject`·`--body`)</li>
 *   <li>Jira·Confluence REST 호출이 보내는 본문(`-d @파일`·`--data-binary @파일`·`--rawfile 이름 파일`·인라인 JSON)</li>
 *   <li>heredoc 으로 작업용 경로에 쓴 초안 파일</li>
 *   <li>`--dry-run` 출력이 Jira ADF·Slack 블록 JSON 이면 그 미리보기</li>
 * </ul>
 */
/** 명령 안에서 먼저 정한 셸 변수(`D=/tmp/x`·`export D=…`)를 뒤쪽의 `$D`·`${D}` 자리에 풀어 넣는다. */
export function expandShellVars(command: string): string {
  const vars: Record<string, string> = {}
  // 따옴표 값은 여러 줄일 수 있다(M="제목\n\n본문" 처럼 커밋 메시지를 변수에 담는 경우). 큰따옴표 안 \" 는 글자로 본다
  for (const m of command.matchAll(/(?:^|[\n;&]\s*)(?:export\s+)?([A-Za-z_]\w*)=("(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|]+)/g)) {
    const name = m[1] ?? ''
    const raw = m[2] ?? ''
    const v = raw.startsWith('"') ? raw.slice(1, -1).replace(/\\(["\\$`])/g, '$1') : raw.replace(/^'|'$/g, '')
    // 처음 정한 값만 쓰고, 명령 치환이 든 값과 따옴표 없이 괄호가 든 값(heredoc 속 다른 언어 코드)은 셸 변수로 보지 않는다
    if (name in vars || /\$\(|`/.test(v) || (!/^["']/.test(raw) && /[()[\]]/.test(v))) continue
    vars[name] = v.replace(/\$\{?(\w+)\}?/g, (all, n: string) => vars[n] ?? all)
  }
  return command.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (all, n: string) => vars[n] ?? all)
}

/**
 * 파일로 쓰는 heredoc(`cat > 파일 <<X`·`cat <<X > 파일`·`tee 파일 <<X`)의 본문을 비운 명령. 그 본문은 실행되지 않는 글이라
 * 안에 든 예시 명령(`curl --data @a.json` 등)을 실제 호출로 보지 않게 한다. 인터프리터에 넘기는 heredoc(`python3 - <<X`)은 그대로 둔다.
 */
export function withoutFileHeredocs(command: string): string {
  return command
    .replace(/((?:cat|tee)\s+(?:-a\s+)?>?>?\s*['"]?[^\s'"<>]+['"]?\s*<<-?\s*['"]?(\w+)['"]?)\n[\s\S]*?\n(\s*\2\b)/g, '$1\n$3')
    .replace(/(cat\s+<<-?\s*['"]?(\w+)['"]?\s*>>?\s*['"]?[^\s'"<>]+['"]?)\n[\s\S]*?\n(\s*\2\b)/g, '$1\n$3')
}

export async function bashDrafts(command: string, stdout: string, read: Reader, home: string): Promise<AnswerDraft[]> {
  command = expandShellVars(command)
  const out: AnswerDraft[] = []
  const full = (p: string) => (p.startsWith('~/') ? `${home}${p.slice(1)}` : p)
  const tryRead = async (p: string) => {
    try {
      return await read(full(p))
    } catch {
      return null
    }
  }
  if (/\bgh\s+pr\s+create\b/.test(command)) {
    const title = optionOf(command, ['--title', '-t']) ?? ''
    const named = optionOf(command, ['--body-file', '-F'])
    // --body-file - 는 표준입력(heredoc)으로 받은 본문이다
    const file = named === '-' || (named && isUnresolvedPath(named)) ? null : named
    const body = named === '-' ? heredocText(command) : file ? await tryRead(file) : optionOf(command, ['--body', '-b'])
    if (title || body !== null) out.push({ ...EMPTY_DRAFT, kind: 'pr', icon: '📝', label: 'PR 초안', base: file ?? '', title, body: body ?? (file ? `파일을 읽지 못했습니다: ${file}` : '') })
  }
  if (/\bgh\s+pr\s+merge\b/.test(command)) {
    const title = optionOf(command, ['--subject', '-t']) ?? ''
    const body = optionOf(command, ['--body', '-b']) ?? ''
    if (title || body) out.push({ ...EMPTY_DRAFT, kind: 'commit', icon: '✍️', label: 'squash 커밋 메시지', title, body })
  }
  const calls = withoutFileHeredocs(command)
  if (/atlassian\.net|\/rest\/api\/[23]\/|\/wiki\/(api|rest)\//.test(calls) && !/\bgh\s/.test(calls)) {
    const files = [...calls.matchAll(/(?:-d|--data(?:-binary|-raw)?)\s*['"]?@([^\s'"]+)/g), ...calls.matchAll(/--rawfile\s+\w+\s+['"]?([^\s'"]+)/g)].map(m => m[1] ?? '')
    // `@-`(표준 입력)는 파일이 아니므로 뺀다
    for (const f of [...new Set(files)].filter(f => f && f !== '-' && !isUnresolvedPath(f))) {
      const text = await tryRead(f)
      out.push(text === null ? { ...EMPTY_DRAFT, label: '본문 초안', base: f, body: `파일을 읽지 못했습니다: ${f}` } : { ...EMPTY_DRAFT, base: f, ...bodyDraft(text, command) })
    }
    const inline = calls.match(/(?:-d|--data(?:-raw)?)\s+'(\{[\s\S]*?\})'/)?.[1]
    if (files.filter(f => f !== '-').length === 0 && inline && adfToMarkdown(inline) !== null) out.push({ ...EMPTY_DRAFT, ...bodyDraft(inline, command) })
  }
  const heredocs = [
    ...[...command.matchAll(/(?:cat|tee)\s+>?\s*['"]?([^\s'"<>]+)['"]?\s*<<-?\s*['"]?(\w+)['"]?\n([\s\S]*?)\n\s*\2\b/g)].map(m => ({ path: m[1] ?? '', text: m[3] ?? '' })),
    ...[...command.matchAll(/cat\s+<<-?\s*['"]?(\w+)['"]?\s*>\s*['"]?([^\s'"<>]+)['"]?\n([\s\S]*?)\n\s*\1\b/g)].map(m => ({ path: m[2] ?? '', text: m[3] ?? '' })),
  ]
  for (const h of heredocs) {
    const doc = classifyDraft(h.path, h.text)
    if (doc) out.push({ ...EMPTY_DRAFT, kind: doc.kind, icon: doc.icon, label: [doc.label, doc.file].filter(Boolean).join('  '), title: doc.title, body: doc.body })
  }
  const orca = command.match(/\borca\s+orchestration\s+(send|reply|dispatch)\b/)
  if (orca) {
    const to = optionOf(command, ['--to', '--id', '--terminal']) ?? ''
    const subject = optionOf(command, ['--subject']) ?? ''
    const body = optionOf(command, ['--body', '--message']) ?? ''
    if (subject || body) out.push({ ...EMPTY_DRAFT, kind: 'message', icon: '📤', label: orca[1] === 'reply' ? '보낸 답장' : '보낸 지시', repo: to, title: subject, body })
  }
  if (/--dry-run\b/.test(command) && stdout.trim().startsWith('{')) {
    const d = bodyDraft(stdout.trim(), command)
    if (d.kind === 'jira' || d.kind === 'message') out.push({ ...EMPTY_DRAFT, ...d, label: `${d.label} 미리보기` })
  }
  return out
}

/**
 * MCP 도구 인자 속 초안: Jira 이슈 생성·수정·댓글, Confluence 페이지 생성·수정, Slack 메시지 보내기·초안·예약.
 * 해당 도구가 아니면 null.
 */
export function mcpDraft(tool: string, input: unknown): AnswerDraft | null {
  const a = (input ?? {}) as Record<string, unknown>
  const str = (v: unknown): string => (typeof v === 'string' ? v : v && typeof v === 'object' ? adfToMarkdown(JSON.stringify(v)) ?? JSON.stringify(v, null, 1) : '')
  const fields = (a.fields ?? {}) as Record<string, unknown>
  if (/createJiraIssue|editJiraIssue/i.test(tool)) {
    const title = str(a.summary ?? fields.summary)
    const body = str(a.description ?? fields.description)
    const key = str(a.issueIdOrKey ?? a.issueKey)
    return { ...EMPTY_DRAFT, kind: 'jira', icon: '🏷️', label: /create/i.test(tool) ? 'Jira 이슈 생성' : 'Jira 이슈 수정', repo: key, title, body }
  }
  if (/addCommentToJiraIssue/i.test(tool)) return { ...EMPTY_DRAFT, kind: 'jira', icon: '🏷️', label: 'Jira 댓글', repo: str(a.issueIdOrKey), body: str(a.commentBody ?? a.body) }
  if (/createConfluencePage|updateConfluencePage/i.test(tool)) {
    const raw = str(a.body)
    const body = /<(h[1-6]|p|table|ul|ac:[\w-]+)[\s>]/.test(raw) ? storageToMarkdown(raw) : raw
    return { ...EMPTY_DRAFT, kind: 'confluence', icon: '📄', label: /create/i.test(tool) ? 'Confluence 페이지 생성' : 'Confluence 페이지 수정', title: str(a.title), body }
  }
  if (/slack_send_message|slack_schedule_message|send_message_draft/i.test(tool)) {
    const label = /draft/i.test(tool) ? 'Slack 초안' : /schedule/i.test(tool) ? 'Slack 예약 메시지' : 'Slack 메시지'
    const where = str(a.channel_id ?? a.channel ?? a.thread_ts)
    return { ...EMPTY_DRAFT, kind: 'message', icon: '💬', label, repo: where, body: str(a.message ?? a.text) }
  }
  return null
}

/** 도구 인자 속 초안: MCP 도구(mcpDraft)와 다른 세션·에이전트에 보내는 SendMessage. 해당 없으면 null. */
export function inputDraft(tool: string, input: unknown): AnswerDraft | null {
  if (tool === 'SendMessage') {
    const a = (input ?? {}) as { to?: unknown; message?: unknown; summary?: unknown }
    const body = typeof a.message === 'string' ? a.message : a.message ? JSON.stringify(a.message, null, 1) : ''
    return body ? { ...EMPTY_DRAFT, kind: 'message', icon: '📤', label: '보낸 메시지', repo: String(a.to ?? ''), title: typeof a.summary === 'string' ? a.summary : '', body } : null
  }
  return tool.startsWith('mcp__') ? mcpDraft(tool, input) : null
}

/** 훅·정책이 막아 실패한 도구 호출이면 그 사유 전문(카드로 펼친다). 아니면 빈 문자열. */
export function blockedReason(isErrored: boolean, output: unknown): string {
  if (!isErrored || typeof output !== 'string') return ''
  return /hook|훅|차단|막(았|습니다|음)|blocked|denied by|PreToolUse/i.test(output) ? output.trim() : ''
}

/**
 * 묶여 접히는 도구 호출(읽기·검색·짧은 명령 묶음) 가운데 카드가 붙을 호출이 있는지.
 * 있으면 묶음을 펼쳐 각 호출의 실행 기록(과 카드)이 보이게 한다.
 */
export function callNeedsCard(tool: string, input: unknown, extra?: RegExp): boolean {
  const a = (input ?? {}) as { command?: unknown; file_path?: unknown }
  const command = typeof a.command === 'string' ? a.command : ''
  const path = typeof a.file_path === 'string' ? a.file_path : ''
  if (tool === 'Bash') return CARD_COMMAND.test(command) || Boolean(extra?.test(command))
  if (/^(Read|Write|Edit|MultiEdit)$/.test(tool)) return (isWorkPath(path) && /\.(md|json|html?|txt)$/i.test(path)) || /(^|\/)pr-[^/]*\.md$/i.test(path) || Boolean(extra?.test(path))
  return tool === 'ReportFindings' || tool === 'SendMessage' || tool.startsWith('mcp__')
}

const CARD_COMMAND = /\borca\s+orchestration\s+(check|inbox|worker-read|send|reply)\b|rule-sync\/feedback\.py|\bgh\s+pr\s+(create|merge)\b|atlassian\.net|\/rest\/api\/|<<-?\s*['"]?\w+|--dry-run|\bgit\b[^\n]*\bcommit\b|agent-run/

/** 훅·정책이 막은 사유 전문 카드 */
export function BlockedCard({ ui, reason, width = 80 }: { ui: Ui; reason: string; width?: number }) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="error" paddingX={1} marginTop={1}>
      <Text bold color="error">
        ⛔ 막힌 사유
      </Text>
      <CardRule ui={ui} width={width - 4} />
      <Text wrap="wrap">{reason}</Text>
    </Box>
  )
}
