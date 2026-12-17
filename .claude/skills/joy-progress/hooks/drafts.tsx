// 초안 카드(작업 지시서·커밋 메시지·Jira·Confluence·메시지 초안·그 밖 마크다운): 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import { Markdown } from './markdown'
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

/** 작업용 경로(임시·scratchpad·specs)인지. 레포 문서·규칙·소스·블로그 원고는 카드로 그리지 않는다. */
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

/** git commit 명령에서 메시지 파일(-F)이나 메시지 글(-m, heredoc)을 뽑는다. 커밋이 아니면 null. */
export function commitMessageOf(command: string): { file?: string; text?: string } | null {
  if (!/\bgit\b[^\n]*\bcommit\b/.test(command)) return null
  const file = command.match(/\bcommit\b[^\n]*?(?:-F|--file)[=\s]+["']?([^\s"']+)/)?.[1]
  if (file) return { file }
  const heredoc = command.match(/<<-?\s*['"]?(\w+)['"]?\n([\s\S]*?)\n\s*\1\b/)
  if (heredoc) return { text: heredoc[2] ?? '' }
  const ms = [...command.matchAll(/(?:-m|--message)[=\s]+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g)].map(m => (m[1] ?? m[2] ?? '').replace(/\\"/g, '"'))
  return ms.length > 0 ? { text: ms.join('\n\n') } : null
}

// ---------------------------------------------------------------- 판별

const KIND: Record<DraftKind, { icon: string; label: string }> = {
  spec: { icon: '📋', label: '작업 지시서' },
  commit: { icon: '✍️', label: '커밋 메시지' },
  jira: { icon: '🎫', label: 'Jira 본문 초안' },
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
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={d.missing ? 'inactive' : 'claude'} paddingX={1} marginTop={1}>
      <Text bold>{`${d.icon} ${[d.label, d.file].filter(Boolean).join(' · ')}`}</Text>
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

/** 경로의 초안 파일을 읽어 카드 내용을 만든다. 읽지 못하면 경로만 남긴다. 해당 없는 파일이면 null. */
export async function loadDraftDoc(read: (path: string) => Promise<string>, home: string, path: string, force?: DraftKind): Promise<Omit<DraftDoc, 'toolUseId' | 'at'> | null> {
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
  if (call.tool === 'Bash' && typeof call.command === 'string') {
    const msg = commitMessageOf(call.command)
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
  kind: DraftKind | 'pr' | 'ledger'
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
  if (/json/i.test(lang) || body.trim().startsWith('{')) return adfToMarkdown(body) !== null ? { kind: 'jira', icon: '🎫', label: /댓글|comment/i.test(context) ? 'Jira 댓글 초안' : 'Jira 본문 초안' } : null
  if (/html|xml/i.test(lang) || /<(h[1-6]|p|table)[\s>]/.test(body)) return { kind: 'confluence', icon: '📄', label: 'Confluence 초안' }
  if (/PR\s*(본문|body|설명)|pull request/i.test(context)) return { kind: 'pr', icon: '📝', label: 'PR 본문 초안' }
  if (/jira|티켓\s*(본문|댓글)/i.test(context)) return { kind: 'jira', icon: '🎫', label: /댓글/.test(context) ? 'Jira 댓글 초안' : 'Jira 본문 초안' }
  if (/confluence|위키|컨플/i.test(context)) return { kind: 'confluence', icon: '📄', label: 'Confluence 초안' }
  if (/slack|슬랙|메일|mail|답장|회신|공지|메시지\s*(초안|문안)|문안/i.test(context)) return { kind: 'message', icon: '💬', label: '메시지 초안' }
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
      if (body.length < 2) continue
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
      <Text bold>{`${d.icon} ${[d.label, d.repo, d.rows ? `${d.rows.length}건` : ''].filter(Boolean).join(' · ')}`}</Text>
      {d.base && (
        <Text color="subtle" wrap="wrap">
          {d.base}
        </Text>
      )}
      {d.files.map(f => (
        <Text key={f.path} wrap="wrap" color={f.isNew ? 'success' : undefined}>
          {`  ${f.isNew ? '🆕' : '·'} ${f.path}`}
        </Text>
      ))}
      {d.title && (
        <Text bold wrap="wrap">
          {d.title}
        </Text>
      )}
      {d.body.trim() ? <Markdown ui={ui} text={d.body} width={width - 4} /> : null}
      {d.rows && d.rows.length > 0 ? <LedgerRows ui={ui} rows={d.rows} width={width - 4} /> : null}
      {d.trailers.map(t => (
        <Text key={t} color="inactive" wrap="wrap">
          {t}
        </Text>
      ))}
    </Box>
  )
}
