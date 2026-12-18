// rule-sync 피드백 원장(feedback.py) 출력 카드: 대응표·미처리 피드백·확인·상태. 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import type { RenderChildren } from 'claude-code'

import { CardRule, Markdown } from './markdown'
import { Table, cellWidth } from './table'
import type { Cell, Col, Ui } from './table'

/** 대응표 한 행: 피드백 id·메시지·처리 종류·근거(반영 위치) */
export type LedgerRow = { id: string; message: string; kind: string; note: string }
export type PendingItem = { id: string; ts: string; who: string; text: string }
export type RuleSyncKind = 'table' | 'pending' | 'check' | 'status'

const unescape = (s: string) => s.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n').trim()
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map(c => unescape(c))

/** 머리 줄에 '처리' 와 '근거'(또는 '반영 위치') 열이 있는 마크다운 표인지 */
export function isLedgerHeader(line: string): boolean {
  const cells = cellsOf(line)
  return /^\s*\|/.test(line) && cells.some(c => /^처리/.test(c)) && cells.some(c => /근거|반영\s*위치/.test(c))
}

/** 대응표(마크다운 표)의 행을 읽는다. 열은 머리 줄 이름으로 찾는다(id·메시지·처리·근거/반영 위치). */
export function parseLedgerTable(text: string): LedgerRow[] {
  const lines = text.split('\n')
  const at = lines.findIndex(isLedgerHeader)
  if (at < 0) return []
  const head = cellsOf(lines[at] ?? '')
  const col = (re: RegExp) => head.findIndex(c => re.test(c))
  const ci = { id: col(/^id$/i), message: col(/메시지|내용|피드백/), kind: col(/^처리/), note: col(/근거|반영\s*위치/) }
  const rows: LedgerRow[] = []
  for (const line of lines.slice(at + 1)) {
    if (!/^\s*\|/.test(line)) break
    if (/^\s*\|[\s:|-]+\|?\s*$/.test(line)) continue
    const c = cellsOf(line)
    rows.push({ id: c[ci.id] ?? '', message: c[ci.message] ?? '', kind: c[ci.kind] ?? '', note: c[ci.note] ?? '' })
  }
  return rows
}

/** 미처리 피드백 목록을 읽는다: `=== F0159 (시각)` 또는 `[F0001] 시각 (에이전트)` 머리 줄 뒤 본문. */
export function parsePendingFeedback(text: string): PendingItem[] {
  const items: PendingItem[] = []
  let cur: PendingItem | null = null
  for (const line of text.split('\n')) {
    const a = line.match(/^===\s+(\S+)\s+\(([^)]*)\)\s*$/)
    const b = line.match(/^\[(\S+)\]\s+(\S+)(?:\s+\(([^)]*)\))?\s*$/)
    if (a || b) {
      cur = a ? { id: a[1] ?? '', ts: a[2] ?? '', who: '', text: '' } : { id: b?.[1] ?? '', ts: b?.[2] ?? '', who: b?.[3] ?? '', text: '' }
      items.push(cur)
      continue
    }
    if (/^미처리\s+\d+건/.test(line)) {
      cur = null
      continue
    }
    if (cur) cur.text = cur.text ? `${cur.text}\n${line}` : line
  }
  return items.map(i => ({ ...i, text: i.text.trim() }))
}

/** check 출력: 남은 이유(`- …` 줄)와 통과 여부 */
export function parseRuleSyncCheck(text: string, isErrored: boolean): { ok: boolean; reasons: string[]; summary: string } {
  const reasons = text
    .split('\n')
    .filter(l => /^\s*-\s+\S/.test(l))
    .map(l => l.replace(/^\s*-\s+/, '').trim())
  const summary = text.split('\n').find(l => l.trim() && !/^\s*-\s/.test(l))?.trim() ?? ''
  return { ok: !isErrored && reasons.length === 0, reasons, summary }
}

/**
 * feedback.py 실행 명령이면 그 하위 명령(table·pending·check·status). 한 줄에 여럿을 이어 실행했으면
 * 승인 전에 봐야 할 대응표(table)를 먼저, 그다음 check·pending·status 순으로 고른다.
 */
export function ruleSyncCommandOf(command: string): RuleSyncKind | null {
  const found = [...command.matchAll(/rule-sync\/feedback\.py['"]?\s+(table|pending|check|status)\b/g)].map(m => m[1] as RuleSyncKind)
  return (['table', 'check', 'pending', 'status'] as const).find(k => found.includes(k)) ?? null
}

/** 대응표 행을 건마다 세로로 쌓아 그린다(머리 `F0165  피드백아님`, 메시지·근거 전문). */
export function LedgerRows({ ui, rows, width = 80 }: { ui: Ui; rows: LedgerRow[]; width?: number }) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" gap={1}>
      {rows.map((r, i) => (
        <Box key={`${r.id}-${String(i)}`} flexDirection="column">
          <Text bold color="claude" wrap="wrap">{`${r.id}${r.kind ? `  ${r.kind}` : ''}`}</Text>
          {r.message && <Markdown ui={ui} text={r.message} width={width} />}
          {r.note && (
            <Text color="subtle" wrap="wrap">
              {`근거  ${r.note}`}
            </Text>
          )}
        </Box>
      ))}
    </Box>
  )
}

/** 글을 폭 w 칸 안의 줄들로 나눈다(표 칸 안에서 줄바꿈해 다 보이게). */
export function wrapCells(text: string, w: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const ch of para) {
      if (cellWidth(line + ch) > w) {
        out.push(line)
        line = ''
      }
      line += ch
    }
    out.push(line)
  }
  return out.filter((l, i) => l.trim() || i === 0)
}

const LEDGER_COLS: Col[] = [
  { title: 'id', width: 5 },
  { title: '처리', width: 8 },
  { title: '메시지', width: 40, max: 40 },
  { title: '근거', width: 36, max: 36 },
]
const FILE_COLS: Col[] = [
  { title: '상태', width: 4 },
  { title: '파일', width: 40, max: 80 },
]

/** 원장 출력에서 대응표 앞의 미처리 목록(pending 을 이어 실행한 경우)과 나머지를 가른다 */
function splitPending(output: string): { pending: string; rest: string } {
  const lines = output.split('\n')
  const at = lines.findIndex(l => /^\s*\|/.test(l) || /^승인 대기 중인/.test(l) || /^미처리 \d+건:/.test(l))
  if (at <= 0) return { pending: '', rest: output }
  return { pending: lines.slice(0, at).join('\n'), rest: lines.slice(at).join('\n') }
}

/** feedback.py 실행 결과 카드 */
/** 대응표 카드에 함께 보일 변경된 파일(승인 도장이 파일 상태도 남기므로 승인 대상이다) */
export type ChangedPath = { path: string; status: string }

export function RuleSyncCard({ ui, kind, output, isErrored, width = 80, files = [] }: { ui: Ui; kind: RuleSyncKind; output: string; isErrored: boolean; width?: number; files?: ChangedPath[] }) {
  const { Box, Text } = ui
  const inner = width - 4
  const frame = (title: string, color: string, body: RenderChildren) => (
    <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1} marginTop={1}>
      <Text bold>{title}</Text>
      <CardRule ui={ui} width={inner} />
      <Box flexDirection="column" gap={1}>
        {body}
      </Box>
    </Box>
  )
  if (kind === 'table') {
    // pending 을 이어 실행했으면 미처리 목록과 대응표를 한 카드에 함께 보인다
    const { pending, rest } = splitPending(output)
    const items = parsePendingFeedback(pending)
    const rows = parseLedgerTable(rest)
    const notes = rest
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('|') && !/^승인 대기 중인 처리 결과 없음|^\d+건/.test(l))
    const ledger: Cell[][] = rows.map(r => [
      { text: r.id, bold: true, color: 'claude' },
      { text: r.kind },
      { lines: wrapCells(r.message, 40).map(t => [{ text: t }]) },
      { lines: wrapCells(r.note, 36).map(t => [{ text: t, color: 'subtle' }]) },
    ])
    const fileRows: Cell[][] = files.map(f => [{ text: f.status, color: 'subtle' }, { text: f.path }])
    const head = (text: string, color?: string) => (
      <Text bold color={color}>
        {text}
      </Text>
    )
    return frame(
      '✍️ rule-sync 대응표',
      'claude',
      <Box flexDirection="column" gap={1}>
        {pending.trim() && (
          <Box flexDirection="column">
            {head(items.length > 0 ? `💬 미처리 피드백 ${items.length}건` : '💬 미처리 피드백 없음', items.length > 0 ? 'warning' : 'success')}
            {items.map(it => (
              <Box key={it.id} flexDirection="column">
                <Text color="claude" wrap="wrap">{`${it.id}  ${it.ts}${it.who ? `  ${it.who}` : ''}`}</Text>
                <Markdown ui={ui} text={it.text} width={inner} />
              </Box>
            ))}
          </Box>
        )}
        <Box flexDirection="column">
          {head(rows.length > 0 ? `📋 처리 결과 ${rows.length}건` : '📋 승인 대기 처리 결과 없음')}
          {rows.length > 0 && <Table ui={ui} avail={inner} cols={LEDGER_COLS} rows={ledger} />}
        </Box>
        {files.length > 0 && (
          <Box flexDirection="column">
            {head(`📝 변경된 파일 ${files.length}개 (승인하면 지금 상태로 도장을 찍습니다)`)}
            <Table ui={ui} avail={inner} cols={FILE_COLS} rows={fileRows} />
          </Box>
        )}
        {notes.map(n => (
          <Text key={n} color="subtle" wrap="wrap">
            {n}
          </Text>
        ))}
      </Box>,
    )
  }
  if (kind === 'pending') {
    const items = parsePendingFeedback(output)
    return frame(
      `💬 미처리 피드백 ${items.length}건`,
      items.length > 0 ? 'warning' : 'success',
      items.length === 0 ? (
        <Text color="success">없음</Text>
      ) : (
        <Box flexDirection="column" gap={1}>
          {items.map(it => (
            <Box key={it.id} flexDirection="column">
              <Text bold color="claude" wrap="wrap">{`${it.id}  ${it.ts}${it.who ? `  ${it.who}` : ''}`}</Text>
              <Markdown ui={ui} text={it.text} width={inner} />
            </Box>
          ))}
        </Box>
      ),
    )
  }
  if (kind === 'check') {
    const c = parseRuleSyncCheck(output, isErrored)
    return frame(
      c.ok ? '✅ rule-sync 확인 통과' : `❌ rule-sync 확인 남은 이유 ${c.reasons.length}건`,
      c.ok ? 'success' : 'error',
      <Box flexDirection="column">
        {c.summary && (
          <Text color="subtle" wrap="wrap">
            {c.summary}
          </Text>
        )}
        {c.reasons.map(r => (
          <Text key={r} wrap="wrap">{`• ${r}`}</Text>
        ))}
      </Box>,
    )
  }
  return frame(
    '📒 rule-sync 원장',
    'inactive',
    <Text color="subtle" wrap="wrap">
      {output.trim()}
    </Text>,
  )
}
