// rule-sync 피드백 원장(feedback.py) 출력 카드: 대응표·미처리 피드백·확인·상태. 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import type { RenderChildren } from 'claude-code'

import { Markdown } from './markdown'
import type { Ui } from './table'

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

/** 대응표 행을 건마다 세로로 쌓아 그린다(머리 `F0165 · 피드백아님`, 메시지·근거 전문). */
export function LedgerRows({ ui, rows, width = 80 }: { ui: Ui; rows: LedgerRow[]; width?: number }) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" gap={1}>
      {rows.map((r, i) => (
        <Box key={`${r.id}-${String(i)}`} flexDirection="column">
          <Text bold color="claude" wrap="wrap">{`${r.id}${r.kind ? ` · ${r.kind}` : ''}`}</Text>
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

/** feedback.py 실행 결과 카드 */
/** 대응표 카드에 함께 보일 바뀐 파일(승인 도장이 파일 상태도 남기므로 승인 대상이다) */
export type ChangedPath = { path: string; status: string }

export function RuleSyncCard({ ui, kind, output, isErrored, width = 80, files = [] }: { ui: Ui; kind: RuleSyncKind; output: string; isErrored: boolean; width?: number; files?: ChangedPath[] }) {
  const { Box, Text } = ui
  const inner = width - 4
  const frame = (title: string, color: string, body: RenderChildren) => (
    <Box flexDirection="column" gap={1} borderStyle="round" borderColor={color} paddingX={1} marginTop={1}>
      <Text bold>{title}</Text>
      {body}
    </Box>
  )
  if (kind === 'table') {
    const rows = parseLedgerTable(output)
    const notes = output.split('\n').filter(l => l.trim() && !/^\s*\|/.test(l)).map(l => l.trim())
    return frame(
      `✍️ rule-sync 대응표 · 처리 결과 ${rows.length}건${files.length > 0 ? ` · 바뀐 파일 ${files.length}개` : ''}`,
      'claude',
      <Box flexDirection="column" gap={1}>
        {notes.map(n => (
          <Text key={n} color="subtle" wrap="wrap">
            {n}
          </Text>
        ))}
        {rows.length > 0 && <LedgerRows ui={ui} rows={rows} width={inner} />}
        {files.length > 0 && (
          <Box flexDirection="column">
            <Text color="subtle">바뀐 파일(승인하면 지금 상태로 도장을 찍습니다)</Text>
            {files.map(f => (
              <Text key={f.path} wrap="truncate-end">{`  ${f.status} ${f.path}`}</Text>
            ))}
          </Box>
        )}
      </Box>,
    )
  }
  if (kind === 'pending') {
    const items = parsePendingFeedback(output)
    return frame(
      `💬 미처리 피드백 · ${items.length}건`,
      items.length > 0 ? 'warning' : 'success',
      items.length === 0 ? (
        <Text color="success">없음</Text>
      ) : (
        <Box flexDirection="column" gap={1}>
          {items.map(it => (
            <Box key={it.id} flexDirection="column">
              <Text bold color="claude" wrap="wrap">{`${it.id} · ${it.ts}${it.who ? ` · ${it.who}` : ''}`}</Text>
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
      c.ok ? '✅ rule-sync 확인 통과' : `❌ rule-sync 확인 · 남은 이유 ${c.reasons.length}건`,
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
