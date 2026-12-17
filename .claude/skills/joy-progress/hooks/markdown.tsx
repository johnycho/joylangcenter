// 가벼운 마크다운 그리기: 헤딩·목록·표·코드 블록·인용·가로줄과 굵게·코드·링크만 다룬다.
// 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import { Table } from './table'
import type { Col, Ui } from './table'

export type Inline = { text: string; bold?: boolean; code?: boolean; href?: string }

export type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; depth: number; bullet: string; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'code'; lines: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' }
  | { kind: 'blank' }

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)>\]]+)/g

/** 한 줄 안의 굵게·코드·링크·맨 URL 을 나눈다. 기호(**, `, [](…))는 뺀다. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ text: text.slice(last, at) })
    if (m[1] !== undefined) out.push({ text: m[1], bold: true })
    else if (m[2] !== undefined) out.push({ text: m[2], code: true })
    else if (m[3] !== undefined) out.push({ text: m[3], href: m[4] ?? '' })
    else if (m[5] !== undefined) out.push({ text: m[5], href: m[5] })
    last = at + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

const plain = (text: string) => parseInline(text).map(s => s.text).join('')
const cellsOf = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
const isSeparator = (line: string) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line)

/** 마크다운 글을 그릴 블록 목록으로 나눈다. 연속 빈 줄은 하나로, 헤딩 앞에는 빈 줄 하나를 둔다. */
export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: Block[] = []
  const push = (b: Block) => {
    const prev = blocks[blocks.length - 1]
    if (b.kind === 'blank' && (!prev || prev.kind === 'blank')) return
    if (b.kind === 'heading' && prev && prev.kind !== 'blank') blocks.push({ kind: 'blank' })
    blocks.push(b)
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (/^\s*```/.test(line)) {
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i] ?? ''); i++) code.push(lines[i] ?? '')
      push({ kind: 'code', lines: code })
      continue
    }
    if (/^\s*\|/.test(line) && isSeparator(lines[i + 1] ?? '')) {
      const header = cellsOf(line)
      const rows: string[][] = []
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i] ?? ''); i++) rows.push(cellsOf(lines[i] ?? ''))
      i--
      push({ kind: 'table', header, rows })
      continue
    }
    if (!line.trim()) {
      push({ kind: 'blank' })
      continue
    }
    const h = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (h) {
      push({ kind: 'heading', level: Math.min(3, h[1]?.length ?? 1), text: h[2] ?? '' })
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      push({ kind: 'rule' })
      continue
    }
    const q = line.match(/^\s*>\s?(.*)$/)
    if (q) {
      push({ kind: 'quote', text: q[1] ?? '' })
      continue
    }
    const li = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)
    if (li) {
      const depth = Math.floor((li[1] ?? '').replace(/\t/g, '  ').length / 2)
      const mark = li[2] ?? '-'
      const box = (li[3] ?? '').match(/^\[([ xX])\]\s+(.*)$/)
      const bullet = box ? (box[1] === ' ' ? '☐' : '☑') : /\d/.test(mark) ? mark : depth === 0 ? '•' : '◦'
      push({ kind: 'list', depth, bullet, text: box ? box[2] ?? '' : li[3] ?? '' })
      continue
    }
    push({ kind: 'para', text: line.trim() })
  }
  while (blocks[blocks.length - 1]?.kind === 'blank') blocks.pop()
  return blocks
}

/** 블록이 차지하는 대략의 줄 수(자르기 기준). */
function linesOf(b: Block): number {
  if (b.kind === 'code') return b.lines.length
  if (b.kind === 'table') return b.rows.length + 2
  return 1
}

/** 앞에서부터 maxLines 줄까지 남기고, 남긴 블록과 잘린 줄 수를 돌려준다. */
export function clipBlocks(blocks: Block[], maxLines: number): { shown: Block[]; more: number } {
  const shown: Block[] = []
  let used = 0
  let more = 0
  for (const b of blocks) {
    const n = linesOf(b)
    if (used >= maxLines) {
      more += n
      continue
    }
    if (used + n > maxLines && b.kind === 'code') {
      const keep = maxLines - used
      shown.push({ kind: 'code', lines: b.lines.slice(0, keep) })
      more += n - keep
      used = maxLines
      continue
    }
    if (used + n > maxLines && b.kind === 'table') {
      const keep = Math.max(0, maxLines - used - 2)
      shown.push({ ...b, rows: b.rows.slice(0, keep) })
      more += b.rows.length - keep
      used = maxLines
      continue
    }
    shown.push(b)
    used += n
  }
  return { shown, more }
}

function InlineText({ ui, text, color, bold }: { ui: Ui; text: string; color?: string; bold?: boolean }) {
  const { Text, Link } = ui
  const segs = parseInline(text)
  return (
    <Text wrap="wrap" color={color} bold={bold}>
      {segs.map((s, i) =>
        s.href ? (
          <Link key={String(i)} href={s.href}>
            <Text color="claude" underline>
              {s.text}
            </Text>
          </Link>
        ) : s.code ? (
          <Text key={String(i)} color="suggestion">
            {s.text}
          </Text>
        ) : s.bold ? (
          <Text key={String(i)} bold>
            {s.text}
          </Text>
        ) : (
          s.text
        ),
      )}
    </Text>
  )
}

/**
 * 마크다운 글을 카드 안에 그린다.
 *
 * @param width 쓸 수 있는 폭(표 열 폭·가로줄 길이)
 * @param maxLines 이 줄 수를 넘으면 자르고 "… n줄 더 (ctrl+o)" 를 붙인다
 * @param more 이미 잘라 낸 줄 수(앞 단계에서 잘랐을 때)
 */
export function Markdown({ ui, text, width = 80, maxLines = 2000, more = 0 }: { ui: Ui; text: string; width?: number; maxLines?: number; more?: number }) {
  const { Box, Text } = ui
  const { shown, more: cut } = clipBlocks(parseMarkdown(text), maxLines)
  const hidden = cut + more
  return (
    <Box flexDirection="column">
      {shown.map((b, i) => {
        const key = String(i)
        if (b.kind === 'blank') return <Text key={key}> </Text>
        if (b.kind === 'heading') return <InlineText key={key} ui={ui} text={b.text} color="claude" bold />
        if (b.kind === 'para') return <InlineText key={key} ui={ui} text={b.text} />
        if (b.kind === 'rule') return <Text key={key} color="inactive">{'─'.repeat(Math.max(4, Math.min(width, 60)))}</Text>
        if (b.kind === 'quote')
          return (
            <Box key={key} flexDirection="row">
              <Text color="inactive">{'│ '}</Text>
              <InlineText ui={ui} text={b.text} color="subtle" />
            </Box>
          )
        if (b.kind === 'list') {
          const lead = `${'  '.repeat(b.depth)}${b.bullet} `
          return (
            <Box key={key} flexDirection="row">
              <Box width={lead.length} flexShrink={0}>
                <Text color="subtle">{lead}</Text>
              </Box>
              <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                <InlineText ui={ui} text={b.text} />
              </Box>
            </Box>
          )
        }
        if (b.kind === 'code')
          return (
            <Box key={key} flexDirection="column" paddingLeft={2}>
              {b.lines.map((l, k) => (
                <Text key={String(k)} color="subtle" wrap="wrap">
                  {l || ' '}
                </Text>
              ))}
            </Box>
          )
        const n = Math.max(b.header.length, ...b.rows.map(r => r.length))
        const cols: Col[] = Array.from({ length: n }, (_, c) => {
          const w = Math.max(plain(b.header[c] ?? '').length, ...b.rows.map(r => plain(r[c] ?? '').length))
          return { title: plain(b.header[c] ?? ''), width: Math.max(4, Math.min(40, w)), min: 4 }
        })
        // 열을 다 넣기에 폭이 모자라면 칸이 잘리지 않게 행마다 세로로(첫 칸 굵게, 나머지는 '머리: 값')
        const need = cols.reduce((a, c) => a + c.width, 0) + (n - 1) * 3
        if (need > width)
          return (
            <Box key={key} flexDirection="column" gap={1}>
              {b.rows.map((r, ri) => (
                <Box key={String(ri)} flexDirection="column">
                  <InlineText ui={ui} text={r[0] ?? ''} bold />
                  {cols.slice(1).map((c, ci) => (
                    <InlineText key={String(ci)} ui={ui} text={`${c.title}: ${r[ci + 1] ?? ''}`} color="subtle" />
                  ))}
                </Box>
              ))}
            </Box>
          )
        return <Table key={key} ui={ui} cols={cols} avail={Math.max(20, width)} rows={b.rows.map(r => cols.map((_, c) => ({ text: plain(r[c] ?? '') })))} />
      })}
      {hidden > 0 && <Text color="inactive">{`… ${hidden}줄 더 (ctrl+o)`}</Text>}
    </Box>
  )
}
