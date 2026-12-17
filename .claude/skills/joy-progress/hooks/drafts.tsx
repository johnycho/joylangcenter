// 초안 카드(작업 지시서·커밋 메시지·Jira·Confluence·메시지 초안·그 밖 마크다운): 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import { Markdown } from './markdown'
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

const BODY_LINES = 160
const BODY_CHARS = 16000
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
  return { kind, icon: k.icon, label, path, file, title: clip(title, 200), body: clip(body.split('\n').slice(0, BODY_LINES).join('\n'), BODY_CHARS) }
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
        d.body.trim() ? <Markdown ui={ui} text={d.body} width={width - 4} maxLines={80} /> : null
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
