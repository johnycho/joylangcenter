// 승인 요청 카드: Claude 세션(coordinator·worker)이 bin/request-approval.sh --title … 로 남긴 결정 요청을
// 같은 범위의 모든 세션 입력창 위에 [승인]·[거절] 카드로 보여 주고, 누르면 요청한 세션에 결과를 보낸다.
// 요청 목록은 세션 사이에 함께 쓰는 파일(~/.local/state/claude-approvals/requests.jsonl)이다.
import type { EngineInterface } from 'claude-code'

import type { ApprovalRequest } from '../types'

export type { ApprovalRequest }

type Dollar = EngineInterface
type Ui = ReturnType<EngineInterface['ui']['resolve']>

const DAY = 86_400

/**
 * mod 가 Claude 에 넣는 프롬프트 앞 표시. 사용자 메시지가 아니므로 피드백 원장 기록 훅이 이 표시로 시작하는 프롬프트를 기록하지 않는다.
 */
/** 함께 기다리기·확인 창 지시 선점의 유효 시간 */
const CLAIM_MS = 120_000

export const MOD_MARK = '[mod:joy-progress]'

export function requestsFile(home: string): string {
  return `${home}/.local/state/claude-approvals/requests.jsonl`
}

/** 결정 기록: --wait 로 기다리는 request-approval.sh 가 이 파일에서 자기 요청 ID 를 찾는다 */
export function decisionsFile(home: string): string {
  return `${home}/.local/state/claude-approvals/decisions.jsonl`
}

async function recordDecision($: Dollar, home: string, id: string, ok: boolean, by: string): Promise<void> {
  let lines: string[] = []
  try {
    lines = (await $.fs.read(decisionsFile(home))).split('\n').filter(Boolean)
  } catch {
    lines = []
  }
  lines.push(JSON.stringify({ id, ok, by, at: Math.floor((await $.clock.now()) / 1000) }))
  await $.fs.write(decisionsFile(home), lines.slice(-200).join('\n') + '\n')
}

/** 요청 목록(한 줄에 하나)을 읽는다. 하루 지난 요청과 깨진 줄은 버린다. */
export function parseRequests(text: string, nowSec: number): ApprovalRequest[] {
  const out: ApprovalRequest[] = []
  for (const line of text.split('\n')) {
    try {
      const r = JSON.parse(line) as Partial<ApprovalRequest>
      if (!r.id || !r.sessionId || !r.title) continue
      if (r.at && nowSec - r.at > DAY) continue
      if (out.some(x => x.id === r.id)) continue
      out.push({ id: r.id, sessionId: r.sessionId, scope: r.scope ?? 'other', title: r.title, detail: r.detail ?? '', cwd: r.cwd ?? '', at: r.at ?? nowSec, orcaPath: r.orcaPath, prevComment: r.prevComment, wait: r.wait === true, origin: r.origin ?? '' })
    } catch {
      // 깨진 줄은 건너뛴다
    }
  }
  return out
}

export async function readRequests($: Dollar, home: string): Promise<ApprovalRequest[]> {
  try {
    return parseRequests(await $.fs.read(requestsFile(home)), Math.floor((await $.clock.now()) / 1000))
  } catch {
    return []
  }
}

/**
 * 기다리는 동안 표시한 Orca 작업 공간(안 읽음 + 메모 "🙋/✍️ 승인 대기")을 원래 메모·읽음으로 되돌린다.
 * 그 사이 메모가 다른 내용으로 바뀌었으면 건드리지 않는다.
 */
export async function orcaRestore($: Dollar, path: string | undefined, prev: string | undefined): Promise<void> {
  if (!path) return
  try {
    const show = await $.process.run(['orca', 'worktree', 'show', '--worktree', `path:${path}`, '--json'], { timeoutMs: 15_000 })
    const d = JSON.parse(show.stdout.replace(/[\u0000-\u001f]/g, ' ')) as { result?: { worktree?: { comment?: string }; comment?: string } }
    const now = d.result?.worktree?.comment ?? d.result?.comment ?? ''
    if (!/^(🙋|✍️) 승인 대기/.test(now)) return
    await $.process.run(['orca', 'worktree', 'set', '--worktree', `path:${path}`, `--comment=${prev ?? ''}`, '--read'], { timeoutMs: 15_000 })
  } catch {
    // Orca 가 없거나 실패하면 표시만 남는다
  }
}

/** 요청을 목록에서 지운다(다른 세션의 카드도 다음 갱신에 사라진다). */
async function removeRequest($: Dollar, home: string, id: string): Promise<void> {
  const left = (await readRequests($, home)).filter(r => r.id !== id)
  await $.fs.write(requestsFile(home), left.map(r => JSON.stringify(r)).join('\n') + (left.length ? '\n' : ''))
}

/**
 * 요청한 세션(과 cc 세션: 오케스트레이션 coordinator 등)에 결과를 보낸다: 이 세션이면 프롬프트로, 다른 세션이면 메시지로.
 * 결과 안내 글을 돌려준다.
 */
export async function decide($: Dollar, home: string, req: ApprovalRequest, ok: boolean, by: string, cc: string[] = [], quietSelf = false): Promise<string> {
  const time = new Date(await $.clock.now()).toTimeString().slice(0, 5)
  const text = ok
    ? `✅ 승인(${time}, ${by}): ${req.title}. 사용자가 승인 카드에서 승인했으니 이어서 진행하세요.`
    : `❌ 거절(${time}, ${by}): ${req.title}. 사용자가 승인 카드에서 거절했으니 진행하지 말고, 필요하면 무엇을 바꿀지 사용자에게 물으세요.`
  await recordDecision($, home, req.id, ok, by)
  await removeRequest($, home, req.id)
  void orcaRestore($, req.orcaPath, req.prevComment)
  const me = await $.session.id()
  // --wait 로 기다리는 요청은 명령 출력으로 결과를 받으므로 요청한 세션에는 메시지를 보내지 않는다(cc 는 보냄)
  const targets = [...(req.wait ? [] : [req.sessionId]), ...cc.filter(id => id !== req.sessionId)]
  const failed: string[] = []
  for (const id of targets) {
    const body = id === req.sessionId ? text : `${text} (요청: ${req.cwd.replace(/^.*\/(IdeaProjects|Documents)\//, '')} 세션 ${req.sessionId.slice(0, 8)})`
    if (id === me) {
      // 이 세션의 확인 창으로 결정했으면 명령 결과로 이미 알고 있으므로 다시 알리지 않는다
      if (!quietSelf) void $.prompt.submit({ text: `${MOD_MARK} ${body}` })
      continue
    }
    const r = await $.session.send({ to: { sessionId: id }, text: body }).catch(() => ({ isDelivered: false as const, reason: '보내기 실패' }))
    if (!r.isDelivered && id === req.sessionId) failed.push(id)
  }
  const head = `${ok ? '✅ 승인' : '❌ 거절'}: ${req.title}`
  if (failed.length > 0) return `⚠️ ${req.title}: 요청한 세션에 알리지 못했습니다(세션이 닫혔을 수 있음)`
  return req.wait ? `${head} · 기다리던 세션이 이어서 진행` : `${head} · 알림 ${targets.length}개 세션`
}

/** 요청마다 [승인]·[거절] 버튼이 있는 카드 */
export function RequestCards({ ui, reqs, avail, msg, onDecide }: { ui: Ui; reqs: ApprovalRequest[]; avail: number; msg: string; onDecide: (req: ApprovalRequest, ok: boolean) => void }) {
  const { Box, Text, Button } = ui
  if (reqs.length === 0 && !msg) return null
  return (
    <Box flexDirection="column" gap={1} borderStyle="round" borderColor="warning" paddingX={1} width={avail}>
      <Text bold color="warning">{`🙋 승인 요청 ${reqs.length}건`}</Text>
      {reqs.slice(0, 3).map((r, i) => (
        <Box key={r.id} flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold wrap="truncate-end">{r.title}</Text>
            <Box flexDirection="row" columnGap={1}>
              <Button key={`ok-${r.id}`} label="승인" hotkey={i === 0 ? 'a' : undefined} onPress={() => onDecide(r, true)} />
              <Button key={`no-${r.id}`} label="거절" hotkey={i === 0 ? 'n' : undefined} onPress={() => onDecide(r, false)} />
            </Box>
          </Box>
          {r.detail && (
            <Text color="subtle" wrap="wrap">
              {r.detail}
            </Text>
          )}
          <Text color="subtle" wrap="truncate-end">{`요청: ${r.cwd.replace(/^.*\/(IdeaProjects|Documents)\//, '')} · ${new Date(r.at * 1000).toTimeString().slice(0, 5)}`}</Text>
        </Box>
      ))}
      {reqs.length > 3 && <Text color="subtle">{`… 외 ${reqs.length - 3}건`}</Text>}
      {msg && (
        <Text color={msg.startsWith('⚠️') ? 'warning' : msg.startsWith('❌') ? 'error' : 'success'} bold>
          {msg}
        </Text>
      )}
    </Box>
  )
}

/** 요청한 세션이 이 범위(roots) 밖인지. 밖이면 범위 안 세션 하나가 함께 기다린다. 경로를 모르면 밖으로 보지 않는다. */
export function isOutside(origin: string | undefined, roots: string[]): boolean {
  if (!origin) return false
  return !roots.some(r => origin === r.replace(/\/$/, '') || origin.startsWith(r.endsWith('/') ? r : `${r}/`))
}

/**
 * 범위 밖 세션이 --wait 로 기다리는 승인을, 범위 안 세션 하나(먼저 선점한 세션)도 함께 기다리게 한다.
 * 그 세션의 Claude 에 프롬프트를 넣어 같은 결정을 기다리게 하므로 그 탭도 Orca 에서 작업 중으로 보인다.
 * 선점은 mod 공용 저장소($.store)로 해서 같은 범위의 여러 세션이 겹쳐 기다리지 않는다.
 */
export async function mirrorWait($: Dollar, key: string, prompt: string): Promise<void> {
  try {
    const me = await $.session.id()
    const now = await $.clock.now()
    // 선점은 2분 동안만 유효하다 — 맡은 세션이 닫히거나 지시를 처리하지 못하면 다른 세션이 다시 맡는다
    const held = (await $.store.get(`mirror:${key}`)) as { owner?: string; at?: number } | string | undefined
    if (held && typeof held === 'object' && held.at && now - held.at < CLAIM_MS) return
    await $.store.set(`mirror:${key}`, { owner: me, at: now })
    const got = (await $.store.get(`mirror:${key}`)) as { owner?: string } | undefined
    if (got?.owner !== me) return
    void $.prompt.submit({ text: `${MOD_MARK} ${prompt}` })
  } catch {
    // 저장소·프롬프트를 못 쓰면 함께 기다리지 않는다(요청한 세션은 그대로 기다린다)
  }
}

/** `request-approval.sh --confirm <요청ID|stamp>` — mod 가 이 명령을 '사람에게 묻기'로 바꿔 Claude Code 확인 창을 띄운다 */
export const CONFIRM_RE = /request-approval\.sh\s+--confirm\s+(\S+)/
