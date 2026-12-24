// 가벼운 마크다운 그리기: 헤딩·목록·표·코드 블록·인용·가로줄과 굵게·코드·링크만 다룬다.
// 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import { Table, cellWidth, multiLine, wideCount } from './table'
import type { Cell, Col, Ui } from './table'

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

/** 줄 맨 앞 `[라벨]` 절 머리(작업 지시서의 `[목표]` 등). 라벨은 2~12자, 바로 뒤가 `(` 인 마크다운 링크는 아니다. */
const SECTION = /^\s*\[([^\]\s][^\]\n]{1,11})\](?!\()(.*)$/

/**
 * 마크다운 글을 그릴 블록 목록으로 나눈다. 연속 빈 줄은 하나로, 헤딩 앞에는 빈 줄 하나를 둔다.
 * 줄 맨 앞 `[라벨]` 로 시작하는 문단은 절로 보아 앞에 빈 줄을 두고 라벨을 굵게 그린다.
 */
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
    const sec = line.match(SECTION)
    if (sec) {
      const prev = blocks[blocks.length - 1]
      if (prev && prev.kind !== 'blank') blocks.push({ kind: 'blank' })
      push({ kind: 'para', text: `**[${sec[1] ?? ''}]**${sec[2] ?? ''}` })
      continue
    }
    push({ kind: 'para', text: line.trim() })
  }
  while (blocks[blocks.length - 1]?.kind === 'blank') blocks.pop()
  return blocks
}

// ---------------------------------------------------------------- 긴 문단 정리

/** 이 길이를 넘는 한 줄 문단만 정리한다 */
const LONG_LINE = 120
/** 문장 끝(한글·닫는 괄호·영숫자 뒤 마침표, 물음표) 뒤 공백 */
const SENTENCE_END = /(?<=(?:[가-힣)a-zA-Z0-9][.。]|[?？]))\s+(?=\S)/g
/** 문장 앞에 오는 `이름:` 꼬리표(한 일·확인 결과·남은 것 등) */
const LABEL = /(?:^|(?<=[.。!?]\s+))([가-힣A-Za-z][가-힣A-Za-z0-9 ·/-]{0,50}):\s+/g
/** 목록 번호: (1) · (1, 추천) · 1) · ① */
const ENUM = /(?:^|(?<=\s))(?:\((\d{1,2})(?:,\s*([^)]{1,12}))?\)|(\d{1,2})\)|([①-⑳]))\s*/g

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'

/** 글을 1부터 이어지는 번호 목록으로 나눈다. 번호가 2개 미만이거나 이어지지 않으면 null. */
function splitEnum(text: string): { lead: string; items: string[]; tail: string } | null {
  const hits: { at: number; end: number; n: number; tag: string }[] = []
  for (const m of text.matchAll(ENUM)) {
    const n = m[1] ? Number(m[1]) : m[3] ? Number(m[3]) : CIRCLED.indexOf(m[4] ?? '') + 1
    if (n !== hits.length + 1) {
      if (n === 1 && hits.length === 0) continue
      if (hits.length >= 2) break
      if (n !== 1) continue
      hits.length = 0
    }
    hits.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, n, tag: m[2] ?? '' })
  }
  if (hits.length < 2) return null
  const items = hits.map((h, i) => {
    const raw = text.slice(h.end, hits[i + 1]?.at ?? text.length).trim().replace(/[,，]\s*$/, '').replace(/,?\s*(그리고|및)$/, '')
    const tag = /추천|recommend/i.test(h.tag) || /^\(?recommended\)?/i.test(raw) ? '**(추천)** ' : h.tag ? `(${h.tag}) ` : ''
    return tag + raw.replace(/^\(?recommended\)?\s*/i, '')
  })
  // 마지막 항목 끝의 물음 문장·뒤이은 문장은 목록 밖으로
  let tail = ''
  const last = items[items.length - 1] ?? ''
  // 물음표가 처음 나오는 문장의 바로 앞 문장 경계에서 자른다
  const q = last.search(/[?？]/)
  const cut = q < 0 ? undefined : [...last.matchAll(SENTENCE_END)].filter(m => (m.index ?? 0) < q).pop()
  if (cut) {
    const at = (cut.index ?? 0) + cut[0].length
    tail = last.slice(at).trim()
    items[items.length - 1] = last.slice(0, at).trim()
  }
  return { lead: text.slice(0, hits[0]?.at ?? 0).trim(), items, tail }
}

/** 문장 단위로 나눈다. 물음표로 끝나는 문장은 굵게. */
function sentencesOf(text: string): string[] {
  return text
    .split(SENTENCE_END)
    .map(t => t.trim())
    .filter(Boolean)
    .map(t => (/[?？]\s*$/.test(t) ? `**${t}**` : t))
}

/** 괄호 밖의 쉼표로 나눈다 */
function splitTopLevel(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? ''
    if ('(（[「'.includes(ch)) depth++
    if (')）]」'.includes(ch)) depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0 && text[i + 1] === ' ') {
      out.push(cur.trim())
      cur = ''
      i++
      continue
    }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/** 긴 문장이 괄호 밖 쉼표로 셋 이상 이어지면 항목마다 한 줄로 */
function itemsOf(sentence: string): string[] {
  if (sentence.length <= LONG_LINE) return [sentence]
  const parts = splitTopLevel(sentence)
  return parts.length >= 3 ? parts : [sentence]
}

/** 꼬리표 없는 한 덩어리를 마크다운 줄로: 번호 목록이 있으면 목록, 없으면 문장마다 목록 한 줄(긴 나열 문장은 항목마다). */
function blockOf(text: string, bullet: boolean): string[] {
  const e = splitEnum(text)
  if (e) {
    const out: string[] = []
    if (e.lead) out.push(...sentencesOf(e.lead).map(t => (bullet ? `- ${t}` : t)), '')
    // 항목이 여러 문장이면 첫 문장만 항목 줄에, 나머지는 그 아래 한 단계 들여 쓴 목록으로. 그런 목록은 항목 사이를 한 줄 띄운다
    const pad = bullet ? '  ' : ''
    const split = e.items.map(it => sentencesOf(it))
    const roomy = split.some(x => x.length > 1)
    split.forEach(([head = '', ...more], i) => {
      if (roomy && i > 0) out.push('')
      out.push(`${pad}${i + 1}. ${head}`)
      for (const m of more) out.push(`${pad}  - ${m}`)
    })
    if (e.tail) out.push('', ...sentencesOf(e.tail).map(t => (bullet ? `- ${t}` : t)))
    return out
  }
  const ss = sentencesOf(text)
  if (ss.length === 1 && itemsOf(ss[0] ?? '').length === 1) return ss
  return ss.flatMap(t => {
    const items = itemsOf(t)
    return items.length === 1 ? [`- ${t}`] : [`- ${items[0]}`, ...items.slice(1).map(x => `- ${x}`)]
  })
}

/**
 * 한 줄로 길게 이어 쓴 문단(에이전트 질문·완료 보고)을 읽기 좋은 마크다운으로 바꾼다.
 *
 * <p>`한 일:`·`확인 결과:` 같은 꼬리표는 굵은 머리로, `(1) … (2) …`·`1) … 2) …` 는 번호 목록으로,
 * 긴 문장 묶음은 문장마다 한 줄로 나누고 물음 문장은 굵게 한다. 이미 줄을 나눈 글·코드 블록·표·목록 줄은 그대로 둔다.
 */
export function structureText(text: string): string {
  const out: string[] = []
  let inCode = false
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(line)) inCode = !inCode
    const plainLine = !inCode && !/^\s*(\||#|>|[-*+]\s|\d+[.)]\s|```)/.test(line)
    if (!plainLine || line.trim().length <= LONG_LINE) {
      out.push(line)
      continue
    }
    const t = line.trim()
    const labels = [...t.matchAll(LABEL)].filter(m => !/^(https?|IBS|payload)$/i.test(m[1] ?? ''))
    if (labels.length === 0) {
      out.push(...blockOf(t, false))
      continue
    }
    const first = labels[0]?.index ?? 0
    if (first > 0) out.push(...blockOf(t.slice(0, first).trim(), false))
    labels.forEach((m, i) => {
      const start = (m.index ?? 0) + m[0].length
      const body = t.slice(start, labels[i + 1]?.index ?? t.length).trim()
      if (out.length > 0) out.push('')
      out.push(`**${(m[1] ?? '').trim()}**`)
      out.push(...blockOf(body, true))
    })
  }
  return out.join('\n')
}

/** 카드 제목 아래 흐린 가로선. 빈 줄보다 덜 떨어져 보이게 제목과 본문을 나눈다(width 는 카드 안쪽 폭). */
export function CardRule({ ui, width = 76 }: { ui: Ui; width?: number }) {
  const { Text } = ui
  // 넘긴 폭(테두리 안쪽 폭) 끝까지 긋는다
  return <Text color="inactive">{'┄'.repeat(Math.max(4, width))}</Text>
}

/** 블록이 차지하는 대략의 줄 수(자르기 기준). */
function linesOf(b: Block): number {
  if (b.kind === 'code') return b.lines.length
  // 머리글·머리글 아래 줄·표 끝 줄 + 행
  if (b.kind === 'table') return b.rows.length + 3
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
      const keep = Math.max(0, maxLines - used - 3)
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

/** 글을 표시 폭 w 안의 줄들로 나눈다. 공백에서 먼저 끊고, 한 낱말이 w 보다 길면 글자 단위로 끊는다. */
export function wrapToWidth(text: string, w: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue
      if (cellWidth(line + word) <= w) {
        line += word
        continue
      }
      if (line.trim()) out.push(line.trimEnd())
      line = ''
      let rest = word.trimStart()
      while (cellWidth(rest) > w) {
        let cut = ''
        for (const ch of rest) {
          if (cellWidth(cut + ch) > w) break
          cut += ch
        }
        out.push(cut)
        rest = rest.slice(cut.length)
      }
      line = rest
    }
    out.push(line.trimEnd())
  }
  return out.length > 0 ? out : ['']
}

/**
 * 열마다 내용 폭(natural)을 room 안에 나눠 준다: 좁은 열은 내용 폭 그대로, 남는 폭은 넓은 열들이 고르게 나눈다.
 * 다 들어가면 내용 폭 그대로.
 */
export function fitColumnWidths(natural: number[], room: number): number[] {
  if (natural.reduce((a, w) => a + w, 0) <= room) return natural
  const widths = natural.map(() => 0)
  let left = natural.map((_, i) => i)
  let rest = room
  for (;;) {
    const share = Math.floor(rest / Math.max(1, left.length))
    const fits = left.filter(i => (natural[i] ?? 0) <= share)
    if (fits.length === 0) {
      left.forEach(i => (widths[i] = share))
      break
    }
    for (const i of fits) {
      widths[i] = natural[i] ?? 0
      rest -= natural[i] ?? 0
    }
    left = left.filter(i => !fits.includes(i))
    if (left.length === 0) break
  }
  return widths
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
        const titles = Array.from({ length: n }, (_, c) => plain(b.header[c] ?? ''))
        const natural = titles.map((t, c) => Math.max(cellWidth(t), ...b.rows.map(r => cellWidth(plain(r[c] ?? '')))))
        // 칸은 자르지 않는다: 폭이 모자라면 칸 안에서 줄을 바꾸고, 열이 너무 좁아지면 행마다 세로로(첫 칸 굵게, 나머지는 '머리: 값')
        const slack = b.rows.reduce((m, r) => Math.max(m, wideCount(r.map(t => ({ text: plain(t) })))), 0)
        const widths = fitColumnWidths(natural, width - (n - 1) * 3 - slack)
        if (widths.some(w => w < 8))
          return (
            <Box key={key} flexDirection="column" gap={1}>
              {b.rows.map((r, ri) => (
                <Box key={String(ri)} flexDirection="column">
                  <InlineText ui={ui} text={r[0] ?? ''} bold />
                  {titles.slice(1).map((t, ci) => (
                    <InlineText key={String(ci)} ui={ui} text={`${t}: ${r[ci + 1] ?? ''}`} color="subtle" />
                  ))}
                </Box>
              ))}
            </Box>
          )
        const cols: Col[] = titles.map((t, c) => ({ title: t, width: widths[c] ?? 4, min: widths[c] ?? 4, max: widths[c] ?? 4 }))
        const rows: Cell[][] = b.rows.map(r => cols.map((col, c) => multiLine(wrapToWidth(plain(r[c] ?? ''), col.width).map(l => [{ text: l }]))))
        return <Table key={key} ui={ui} cols={cols} avail={Math.max(20, width)} rows={rows} />
      })}
      {hidden > 0 && <Text color="inactive">{`… ${hidden}줄 더 (ctrl+o)`}</Text>}
    </Box>
  )
}
