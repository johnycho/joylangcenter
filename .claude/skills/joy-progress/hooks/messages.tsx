// 받은 메시지·하위 에이전트 결과 카드: 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import { CardRule, Markdown, structureText } from './markdown'
import type { Ui } from './table'

/** 리뷰·분석 형식이 아닌 하위 에이전트 결과를 카드로 그릴 만큼 줄인 것. */
export type AgentResultView = {
  type: string
  description: string
  ticket?: string
  headings: string[]
  lines: string[]
  outcome: 'ok' | 'fail' | ''
  /** 마크다운 본문 앞부분 */
  body?: string
}

const BODY_LINES = 2000
const BODY_CHARS = 400000
const PEER_KINDS = /^(peer|peer-send-message|channel|slack-ping|projects-relay)$/
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const stripMd = (s: string) => s.replace(/\*\*|__|`/g, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()

/** 앞쪽 harness 안내 줄(`[Subagent hand-back]`·`[harness: …]` 처럼 대괄호로 시작하는 줄)과 빈 줄을 뺀다. */
export function stripHarness(lines: string[]): string[] {
  let start = 0
  while (start < lines.length && (/^\s*$/.test(lines[start] ?? '') || /^\s*\[(Subagent[^\]]*|harness[^\]]*)\]/i.test(lines[start] ?? ''))) start++
  return lines.slice(start)
}

/** code-reviewer 형식(## Critical·## Recommended 절)인지. 그런 결과는 리뷰 카드가 따로 그린다. */
export function isReviewFormat(text: string): boolean {
  return /^#{2,3}\s+(Critical|Recommended)/im.test(text)
}

/**
 * 다른 에이전트·teammate·다른 세션이 보낸 메시지 본문을 펼쳐 그릴 줄로 나눈다.
 *
 * <p>harness 안내 줄과 다른 세션 메시지 태그는 빼고, 줄바꿈은 그대로 두며 limit 줄까지만 남긴다.
 */
export function parseIncoming(text: string, fromName = '', originKind = '', limit = BODY_LINES): { from: string; icon: string; lines: string[]; more: number } {
  const tag = text.match(/<cross-session-message[^>]*from-name="([^"]*)"[^>]*>([\s\S]*?)(?:<\/cross-session-message>|$)/)
  const body = tag ? (tag[2] ?? '') : text
  const lines = stripHarness(body.replace(/\s+$/, '').split('\n'))
  const isPeer = Boolean(tag) || PEER_KINDS.test(originKind)
  return { from: fromName || tag?.[1] || (isPeer ? '다른 세션' : '에이전트'), icon: isPeer ? '📨' : '🤖', lines: lines.slice(0, limit), more: Math.max(0, lines.length - limit) }
}

/** 하위 에이전트 결과: 앞쪽 '## ' 헤딩들(없으면 첫 6줄), 성공·실패 표현, 마크다운 본문 앞부분. */
export function parseAgentResult(text: string): { headings: string[]; lines: string[]; outcome: 'ok' | 'fail' | ''; body: string } {
  const src = stripHarness(text.split('\n'))
  const headings = [...src.join('\n').matchAll(/^#{2,3}\s+(.+)$/gm)].map(m => clip(stripMd(m[1] ?? ''), 80)).slice(0, 6)
  const lines = headings.length > 0 ? [] : src.map(l => l.trim()).filter(l => l && !/^```/.test(l)).slice(0, 6).map(l => clip(stripMd(l), 200))
  const fail = /실패|오류|에러|\bfail(ed|ure)?\b|\berror\b|BUILD FAILED|못 했|못했|불가/i.test(text)
  const ok = /성공|통과|완료|\bpass(ed)?\b|BUILD SUCCESSFUL|\bsucceeded\b|\bdone\b/i.test(text)
  return { headings, lines, outcome: fail ? 'fail' : ok ? 'ok' : '', body: clip(src.slice(0, BODY_LINES).join('\n'), BODY_CHARS) }
}

/** 받은 메시지를 펼친 카드. 본문은 마크다운으로 그린다. */
export function IncomingCard({ ui, icon, from, text, more = 0, width = 80 }: { ui: Ui; icon: string; from: string; text: string; more?: number; width?: number }) {
  const { Box, Text } = ui
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="inactive" paddingX={1} marginTop={1}>
      <Text bold color="claude">{`${icon} ${from}`}</Text>
      <CardRule ui={ui} width={width - 4} />
      <Markdown ui={ui} text={structureText(text)} width={width - 4} maxLines={BODY_LINES} more={more} />
    </Box>
  )
}

export function AgentResultCard({ ui, r, width = 80, ticketHref }: { ui: Ui; r: AgentResultView; width?: number; ticketHref?: string }) {
  const { Box, Text, Link } = ui
  const color = r.outcome === 'fail' ? 'error' : r.outcome === 'ok' ? 'success' : 'inactive'
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1} marginTop={1}>
      <Box flexDirection="row" columnGap={1}>
        <Text bold>🤖 하위 에이전트 결과</Text>
        {r.ticket && ticketHref && (
          <Link href={ticketHref}>
            <Text bold underline color="claude">
              {r.ticket}
            </Text>
          </Link>
        )}
        {r.outcome && (
          <Text bold color={color}>
            {r.outcome === 'fail' ? '❌' : '✅'}
          </Text>
        )}
        <Text color="subtle" wrap="wrap">{`${r.type}${r.description ? `  ${r.description}` : ''}`}</Text>
      </Box>
      <CardRule ui={ui} width={width - 4} />
      {r.body ? (
        <Markdown ui={ui} text={structureText(r.body)} width={width - 4} />
      ) : (
        <Box flexDirection="column">
          {r.headings.map(heading => (
            <Text key={heading} color="claude" wrap="wrap">{`## ${heading}`}</Text>
          ))}
          {r.lines.map((l, i) => (
            <Text key={String(i)} color="subtle" wrap="wrap">
              {l}
            </Text>
          ))}
        </Box>
      )}
    </Box>
  )
}

// ---------------------------------------------------------------- 코드 리뷰(ReportFindings)

export type Finding = { file: string; line?: number; summary: string; short_summary?: string; failure_scenario?: string; category?: string; severity?: string; verdict?: string; outcome?: string }

/** ReportFindings 도구 입력을 읽는다. 해당 형식이 아니면 null. */
export function parseFindings(input: unknown): { level: string; findings: Finding[] } | null {
  const o = (input ?? {}) as { level?: unknown; findings?: unknown }
  if (!Array.isArray(o.findings)) return null
  const findings = (o.findings as Record<string, unknown>[]).map(f => ({
    file: String(f.file ?? ''),
    line: typeof f.line === 'number' ? f.line : undefined,
    summary: String(f.summary ?? ''),
    short_summary: typeof f.short_summary === 'string' ? f.short_summary : undefined,
    failure_scenario: typeof f.failure_scenario === 'string' ? f.failure_scenario : undefined,
    category: typeof f.category === 'string' ? f.category : undefined,
    severity: typeof f.severity === 'string' ? f.severity : undefined,
    verdict: typeof f.verdict === 'string' ? f.verdict : undefined,
    outcome: typeof f.outcome === 'string' ? f.outcome : undefined,
  }))
  return { level: typeof o.level === 'string' ? o.level : '', findings }
}

const SEVERITY_NAME: Record<string, string> = { important: '중요', pre_existing: '기존', nit: 'Nit' }
const OUTCOME_NAME: Record<string, string> = { fixed: '✅ 고침', skipped: '⏭️ 건너뜀', no_change_needed: '👌 변경 불필요' }

/** 코드 리뷰 결과 카드: 심각도별 건수, 건마다 `파일:줄 · 심각도 · 판정` 머리와 요약·실패 시나리오 전문 */
export function FindingsCard({ ui, level, findings, width = 80 }: { ui: Ui; level: string; findings: Finding[]; width?: number }) {
  const { Box, Text } = ui
  const count = (s: string) => findings.filter(f => (f.severity ?? 'important') === s).length
  const important = count('important')
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={important > 0 ? 'warning' : findings.length === 0 ? 'success' : 'claude'} paddingX={1} marginTop={1}>
      <Box flexDirection="row" columnGap={2}>
        <Text bold>{`🔎 코드 리뷰  ${findings.length}건${level ? `  ${level}` : ''}`}</Text>
        {(['important', 'pre_existing', 'nit'] as const).map(s => (
          <Text key={s} color={count(s) === 0 ? 'subtle' : s === 'important' ? 'warning' : 'subtle'} bold={s === 'important'}>{`${SEVERITY_NAME[s]} ${count(s)}`}</Text>
        ))}
      </Box>
      <CardRule ui={ui} width={width - 4} />
      <Box flexDirection="column" gap={1}>
      {findings.length === 0 && <Text color="success">지적 없음</Text>}
      {findings.map((f, i) => (
        <Box key={String(i)} flexDirection="column">
          <Text bold color="claude" wrap="wrap">
            {[`${f.file}${f.line !== undefined ? `:${f.line}` : ''}`, f.severity ? SEVERITY_NAME[f.severity] ?? f.severity : '', f.verdict ?? '', f.category ?? '', f.outcome ? OUTCOME_NAME[f.outcome] ?? f.outcome : ''].filter(Boolean).join('  ')}
          </Text>
          {f.short_summary && <Text bold wrap="wrap">{f.short_summary}</Text>}
          <Markdown ui={ui} text={f.summary} width={width - 4} />
          {f.failure_scenario && (
            <Text color="subtle" wrap="wrap">
              {`실패 시나리오  ${f.failure_scenario}`}
            </Text>
          )}
        </Box>
      ))}
      </Box>
    </Box>
  )
}
