// joy-progress: joylangcenter 세션 입력창 위에 joy-bot 자동화 상태를 보여 준다.
//   - 자동화별 마지막 실행·결과·다음 실행, state/<이름>-failed 실패 표시(사람이 지워야 다음 실행)
//   - 미커밋 변경 경고(새 글 반영 worker 가 시작 확인에서 실패한다), gh 계정(커밋·푸시는 johnycho)
//   - 선택지 질문·계획 승인·명령 확인 창이 떠 있는 동안 대기 줄과 운영체제 알림
// Orca·상태 파일·git 은 읽기만 한다.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'
import { CONFIRM_RE, RequestCards, decide, isOutside, mirrorWait, readRequests } from './approvals'
import type { ApprovalRequest } from './approvals'

import type { AutomationRow, JoyState } from '../types'
import { EMPTY, Table } from './table'
import type { Cell, Col, Part } from './table'

type Dollar = EngineInterface

const REFRESH_MS = 60_000
const FRAME_MS = 120
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const APPROVAL = '승인 대기: '
const ACCOUNT = 'johnycho'

const joy = atom({ plugin: 'joy-progress', key: 'joy' } as const, null, { shape: 'joy-1' })
const waiting = atom({ plugin: 'joy-progress', key: 'waiting' } as const, '')
const tick = atom({ plugin: 'joy-progress', key: 'tick' } as const, 0)
// 승인 요청 카드(bin/request-approval.sh --title …): 같은 범위의 모든 세션에 [승인]·[거절] 카드를 띄우고 누르면 요청한 세션에 결과를 보낸다
const requests = atom({ plugin: 'joy-progress', key: 'requests' } as const, [] as ApprovalRequest[], { shape: 'req-1' })
const reqMsg = atom({ plugin: 'joy-progress', key: 'reqMsg' } as const, '')
const REQ_SCOPE = 'joylangcenter'
const REQ_POLL_MS = 5000
let reqHome = ''
/** 이 mod 범위의 작업 폴더들 — 이 밖의 세션이 요청하면 범위 안 세션 하나가 함께 기다린다 */
let scopeRoots: string[] = []

// ---------------------------------------------------------------- 읽기·해석 (순수 함수)

/** Orca JSON 은 문자열 안에 제어 문자가 그대로 들어 있을 때가 있어, 공백으로 바꾼 뒤 읽는다. */
export function parseLoose(text: string): unknown {
  return JSON.parse(text.replace(/[\u0000-\u001f]/g, ' '))
}

/** 마지막 실행 상태를 표시용 칸으로 바꾼다. */
export function statusCell(status: string, note: string, frame = 0): Part {
  if (/^(completed|succeeded|success|done)$/.test(status)) return { text: '✅ 완료', color: 'success' }
  if (status === 'skipped_precheck') return { text: `💤 건너뜀${note ? ` · ${note}` : ''}`, color: 'subtle' }
  if (/run|dispatch|pending|queued|start/.test(status)) return { text: `${SPINNER[frame % SPINNER.length] ?? ''} 실행 중`, color: 'suggestion', bold: true }
  if (/fail|error|timeout|cancel/.test(status)) return { text: `❌ 실패${note ? ` · ${note}` : ''}`, color: 'error', bold: true }
  return status ? { text: status, color: 'subtle' } : EMPTY
}

/** 지난 시각을 "n분 전" 으로 적는다. */
export function ago(ms: number | null, now: number): string {
  if (!ms) return '—'
  const m = Math.max(0, Math.round((now - ms) / 60_000))
  if (m < 1) return '방금'
  if (m < 60) return `${m}분 전`
  const h = Math.round(m / 60)
  return h < 48 ? `${h}시간 전` : `${Math.round(h / 24)}일 전`
}

const DAYS = ['일', '월', '화', '수', '목', '금', '토']

/** 다음 실행 시각을 "13:40" 이나 "월 09:00" 으로 적는다. */
export function when(ms: number | null, now: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const hm = d.toTimeString().slice(0, 5)
  return new Date(now).toDateString() === d.toDateString() ? hm : `${DAYS[d.getDay()]} ${hm}`
}

/** `gh auth status` 출력에서 활성 계정을 찾는다. */
export function activeAccount(text: string): string {
  let current = ''
  for (const line of text.split('\n')) {
    const m = line.match(/Logged in to github\.com account (\S+)/)
    if (m) current = m[1] ?? ''
    if (/Active account: true/.test(line) && current) return current
  }
  return ''
}

/** 확인 창이 묻는 호출을 짧게 적는다. */
export function describeCall(tool: string, input: unknown): string {
  const o = (input ?? {}) as Record<string, unknown>
  if (tool === 'Bash' && typeof o.command === 'string') return o.command.replace(/\s+/g, ' ').slice(0, 80)
  if (typeof o.file_path === 'string') return `${tool} ${o.file_path.split('/').slice(-2).join('/')}`
  return tool.replace(/^mcp__/, '').replace(/__/g, ' ')
}

// ---------------------------------------------------------------- 조회

let root = ''
let botDir = ''

async function run($: Dollar, argv: string[]): Promise<{ code: number; out: string }> {
  const r = await $.process.run(argv, { cwd: root, timeoutMs: 30_000 })
  return { code: r.exitCode, out: r.stdout || r.stderr }
}

async function refresh($: Dollar): Promise<void> {
  const errors: string[] = []
  const automations: AutomationRow[] = []
  try {
    const bot = parseLoose(await $.fs.read(`${botDir}/bot.json`)) as { id: string }
    type A = { id: string; name: string; enabled: boolean; lastRunAt?: number | null; nextRunAt?: number | null; bot?: { botId?: string } }
    const list = parseLoose((await run($, ['orca', 'automations', 'list', '--json'])).out) as { result?: { automations?: A[] } }
    for (const a of (list.result?.automations ?? []).filter(x => x.bot?.botId === bot.id)) {
      type R = { status?: string; error?: string | null; precheckResult?: { stdout?: string } | null }
      let status = ''
      let note = ''
      try {
        const runs = parseLoose((await run($, ['orca', 'automations', 'runs', '--id', a.id, '--limit', '1', '--json'])).out) as { result?: { runs?: R[] } | R[] }
        const res = runs.result
        const last = (Array.isArray(res) ? res : res?.runs ?? [])[0]
        status = last?.status ?? ''
        note = status === 'skipped_precheck' ? (last?.precheckResult?.stdout ?? '').trim().split('\n')[0] ?? '' : status.includes('fail') ? last?.error ?? '' : ''
      } catch {
        status = ''
      }
      automations.push({ name: a.name, enabled: a.enabled, lastRunAt: a.lastRunAt ?? null, nextRunAt: a.nextRunAt ?? null, status, note: note.slice(0, 60) })
    }
  } catch (err) {
    errors.push(`자동화: ${String(err).slice(0, 80)}`)
  }
  let failed: string[] = []
  try {
    failed = (await $.fs.list(`${botDir}/state`)).map(x => (typeof x === 'string' ? x : (x as { name: string }).name)).filter(n => n.endsWith('-failed'))
  } catch {
    failed = []
  }
  const git = await run($, ['git', 'status', '--porcelain']).catch(() => ({ code: 1, out: '' }))
  const gh = await $.process.run(['gh', 'auth', 'status'], { timeoutMs: 20_000 }).catch(() => ({ stdout: '', stderr: '' }))
  const value: JoyState = {
    automations,
    failed,
    dirty: git.out.split('\n').filter(l => l.trim()).length,
    ghAccount: activeAccount(`${gh.stdout}\n${gh.stderr}`),
    readAt: await $.clock.now(),
    error: errors.join(' · '),
  }
  await update($, joy, () => value)
}

// ---------------------------------------------------------------- 등록

const COLS: Col[] = [
  { title: '자동화', width: 26, min: 12 },
  { title: '마지막 실행', width: 11, min: 8, drop: 2 },
  { title: '결과', width: 30, min: 10 },
  { title: '다음 실행', width: 10, min: 8, drop: 1 },
]

/** 규칙·모드의 ask 가 분류기 판단 없이 사람에게 가는지 기다려 보는 시간 */
const ASK_GRACE_MS = 1500
/** 판정이 ask 였지만 아직 사람에게 묻는지 모르는 호출 */
const pendingAsk = new Map<string, { what: string; judging: boolean }>()

async function showApproval($: EngineInterface, what: string): Promise<void> {
  await update($, waiting, () => what)
  void $.ui.notify(`⏸ ${what}`)
}

async function pollRequests($: EngineInterface): Promise<void> {
  const list = (await readRequests($, reqHome)).filter(r => r.scope === REQ_SCOPE)
  const before = await read($, requests)
  if (list.map(r => r.id).join() !== before.map(r => r.id).join()) await update($, requests, () => list)
  // 요청한 세션이 기다리지 않고 턴을 끝낸 요청: 범위 안이면 요청한 세션이, 범위 밖이면 범위 안 세션 하나가
  // 확인 창(--confirm)을 띄운다 — 카드가 뜬 탭이 Orca 에서 확인 대기로 보이게.
  {
    const me = await $.session.id().catch(() => '')
    for (const r of list.filter(x => !x.wait && (isOutside(x.origin, scopeRoots) || x.sessionId === me))) {
      const script = `${reqHome}/.claude/skills/joy-progress/bin/request-approval.sh`
      void mirrorWait(
        $,
        `confirm:${r.id}`,
        `🙋 승인 요청 카드가 떠 있습니다: ${r.title}. \`bash ${script} --confirm ${r.id}\` 를 셸 제한 시간 600000ms 로 실행해 이 탭에 확인 창을 띄우세요(사용자가 허용하면 승인, 거부하면 거절). 결과가 나오면 다른 작업은 하지 말고 결과 한 줄만 보고하고 끝내세요.`,
      )
    }
  }
  // 범위 밖 세션이 --wait 로 기다리는 요청은 이 범위 세션 하나도 함께 기다리게 한다(그 탭도 작업 중으로 보이게)
  for (const r of list.filter(x => x.wait && isOutside(x.origin, scopeRoots))) {
    const script = `${reqHome}/.claude/skills/joy-progress/bin/request-approval.sh`
    void mirrorWait(
      $,
      r.id,
      `🙋 다른 세션(${(r.origin ?? '').split('/').slice(-2).join('/')})이 이 레포 승인을 기다립니다: ${r.title}. 이 세션에 확인 창을 띄워 사용자 결정을 받습니다. \`bash ${script} --confirm ${r.id}\` 를 셸 제한 시간 600000ms 로 실행하세요(확인 창이 뜹니다 — 사용자가 허용하면 승인, 거부하면 거절). 결과가 나오면 다른 작업은 하지 말고 결과 한 줄만 보고하고 끝내세요(실제 작업은 요청한 세션이 합니다).`,
    )
  }
  // 새 요청은 운영체제 알림으로 한 번 알린다(같은 mod 를 쓰는 세션끼리 $.store 로 겹치지 않게)
  try {
    const notified = ((await $.store.get('notifiedRequests')) as string[] | undefined) ?? []
    const fresh = list.filter(r => !notified.includes(r.id))
    if (fresh.length > 0) {
      await $.store.set('notifiedRequests', [...notified, ...fresh.map(r => r.id)].slice(-200))
      for (const r of fresh) void $.ui.notify(`🙋 승인 요청: ${r.title}`)
    }
  } catch {
    // 저장소를 못 쓰면 알림만 건너뛴다
  }
}

async function onDecide($: EngineInterface, req: ApprovalRequest, ok: boolean, by: string): Promise<void> {
  const m = await decide($, reqHome, req, ok, by)
  await update($, reqMsg, () => m)
  await pollRequests($)
  $.clock.after(15_000, () => void update($, reqMsg, () => ''))
}

/** 확인 창 문구. 결정할 요청이 없으면 빈 글(확인 창을 띄우지 않음). */
async function confirmReason($: EngineInterface, target: string): Promise<string> {
  if (target === 'stamp') return ''
  const req = (await readRequests($, reqHome)).find(r => r.id === target)
  return req ? `🙋 승인 요청: ${req.title} — 허용 = 승인, 거부 = 거절` : ''
}

/** 확인 창의 허용·거부를 승인·거절로 기록하고 요청한 세션(과 cc)에 알린다 */
async function onConfirm($: EngineInterface, target: string, allowed: boolean): Promise<void> {
  if (target === 'stamp') {
    void allowed
    return
  }
  const req = (await readRequests($, reqHome)).find(r => r.id === target)
  if (!req) return
  const m = await decide($, reqHome, req, allowed, '확인 창', [], true)
  await update($, reqMsg, () => m)
  await pollRequests($)
}

export const register: Register = on => {
  let isActive = false
  let timers: Timer[] = []

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const home = (await $.env.get('HOME')) ?? ''
    root = `${home}/Documents/joylangcenter`
    botDir = `${home}/.orca/bots/joy-bot`
    isActive = e.cwd === root || e.cwd.startsWith(`${root}/`)
    for (const t of timers) t.cancel()
    timers = []
    if (!isActive) return result
    reqHome = (await $.env.get('HOME')) ?? ''
    {
      const home = reqHome
      scopeRoots = [`${home}/Documents/joylangcenter`]
    }
    void pollRequests($)
    timers.push($.clock.every(REQ_POLL_MS, () => void pollRequests($)))
    await update($, waiting, () => '')
    void refresh($)
    timers.push($.clock.every(REFRESH_MS, () => void refresh($)))
    timers.push(
      $.clock.every(FRAME_MS, async () => {
        const s = await read($, joy)
        const moving = (await read($, waiting)) !== '' || (s?.automations ?? []).some(a => /run|dispatch|pending|queued|start/.test(a.status))
        if (moving) await update($, tick, n => (n + 1) % 1000)
      }),
    )
    return result
  })

  on('tool.call', async ($, e, next) => {
    if (!isActive) return next(e)
    if (e.tool === 'AskUserQuestion' || e.tool === 'ExitPlanMode') {
      const what = e.tool === 'ExitPlanMode' ? '계획 승인 대기' : '선택 대기'
      await update($, waiting, () => what)
      void $.ui.notify(`⏸ ${what}: Claude 가 답을 기다립니다`)
      try {
        return await next(e)
      } finally {
        await update($, waiting, () => '')
      }
    }
    const confirmTarget = e.tool === 'Bash' ? e.command.match(CONFIRM_RE)?.[1] : undefined
    if (confirmTarget) {
      const out = await next(e)
      await update($, waiting, () => '')
      await onConfirm($, confirmTarget, out.deny === undefined && !out.isError)
      return out
    }
    let ran: Awaited<ReturnType<typeof next>>
    try {
      ran = await next(e)
    } finally {
      pendingAsk.delete(e.tool_use_id)
      if ((await read($, waiting)).startsWith(APPROVAL)) await update($, waiting, () => '')
    }
    const command = e.tool === 'Bash' ? e.command : ''
    if (e.tool === 'Edit' || e.tool === 'Write' || /git\s|gh\s+auth|orca\s+automations|-failed/.test(command)) void refresh($)
    return ran
  })

  // 확인 창 대기 표시: 실제로 사람에게 묻는 경우만 보여 준다.
  // 훅(PreToolUse)이 낸 ask 는 늘 사람에게 간다 → 바로 표시.
  // 규칙·모드가 낸 ask 는 auto 모드면 분류기(tool.judge)가 먼저 판단한다 → 분류기도 ask 일 때만 표시하고,
  // 분류기가 돌지 않으면(기본 모드) 잠깐 뒤 표시한다. 분류기가 허용하면 아무것도 띄우지 않는다.
  on('tool.check', async ($, e, next) => {
    // --confirm 명령은 Claude Code 확인 창으로 바꾼다(그 탭이 Orca 에서 확인 대기로 보인다)
    const target = isActive && e.tool === 'Bash' ? String((e.input as { command?: unknown } | undefined)?.command ?? '').match(CONFIRM_RE)?.[1] : undefined
    if (target) {
      const r0 = await next(e)
      const reason = await confirmReason($, target)
      if (!reason) return r0
      await update($, waiting, () => `확인 대기: ${reason}`)
      void $.ui.notify(`⏸ ${reason}`)
      return { ...r0, decision: 'ask', reason }
    }
    const r = await next(e)
    if (isActive && r.decision === 'ask' && !e.op && e.tool !== 'AskUserQuestion' && e.tool !== 'ExitPlanMode') {
      const what = `${APPROVAL}${describeCall(e.tool, e.input)}`
      const id = e.tool_use_id
      if (r.hook || !id) await showApproval($, what)
      else {
        pendingAsk.set(id, { what, judging: false })
        $.clock.after(ASK_GRACE_MS, () => {
          const p = pendingAsk.get(id)
          if (p && !p.judging) {
            pendingAsk.delete(id)
            void showApproval($, p.what)
          }
        })
      }
    }
    return r
  })

  on('tool.judge', async ($, e, next) => {
    const p = pendingAsk.get(e.tool_use_id)
    if (p) p.judging = true
    const r = await next(e)
    if (p) {
      pendingAsk.delete(e.tool_use_id)
      if (r.decision === 'ask') await showApproval($, p.what)
    }
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!isActive || e.props.hasSurvey) return next(e)
    const reqs = await read($, requests)
    const rmsg = await read($, reqMsg)
    const s = await read($, joy)
    const wait = await read($, waiting)
    const frame = await read($, tick)
    if (!s && !wait && reqs.length === 0 && !rmsg) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const outer = Math.max(40, e.props.bodyColumns)
    const now = s?.readAt ?? 0
    const rows: Cell[][] = (s?.automations ?? []).map(a => [
      { text: `${a.enabled ? '' : '⏸ '}${a.name}`, bold: true, color: a.enabled ? undefined : 'subtle' },
      { text: ago(a.lastRunAt, now), color: 'subtle' },
      statusCell(a.status, a.note, frame),
      { text: when(a.nextRunAt, now), color: 'subtle' },
    ])
    const warnings: Part[] = []
    for (const f of s?.failed ?? []) warnings.push({ text: `❗ ${f}: 실패 표시가 남아 있어 다음 실행을 건너뜁니다(원인을 확인한 뒤 파일을 지워야 다시 돕니다)`, color: 'error', bold: true })
    if ((s?.dirty ?? 0) > 0) warnings.push({ text: `❗ 미커밋 변경 ${s?.dirty}개: 커밋·푸시 전까지 네이버 새 글 반영 worker 가 시작 확인에서 실패합니다`, color: 'warning', bold: true })
    if (s && s.ghAccount && s.ghAccount !== ACCOUNT) warnings.push({ text: `⏳ gh 계정 ${s.ghAccount}: 커밋·푸시 전에 ${ACCOUNT} 로 전환이 필요합니다`, color: 'warning' })
    if (s?.error) warnings.push({ text: `⚠️ 조회 실패 ${s.error}`, color: 'warning' })
    const hasIssue = warnings.some(w => w.color === 'error' || w.color === 'warning')
    return (
      <Box flexDirection="column" gap={1} marginTop={1}>
        <RequestCards ui={ui} reqs={reqs} avail={Math.max(40, e.props.bodyColumns)} msg={rmsg} onDecide={(r, ok) => void onDecide($, r, ok, 'joylangcenter')} />
        {wait && (
          <Text color="warning" bold wrap="truncate-end">
            {`${SPINNER[frame % SPINNER.length] ?? ''} ⏸️ ${wait} · Claude 가 답을 기다립니다`}
          </Text>
        )}
        {s && (
          <Box flexDirection="column" gap={1} borderStyle="round" borderColor={hasIssue ? 'warning' : 'claude'} paddingX={1} width={outer}>
            <Box flexDirection="row" justifyContent="space-between">
              <Text bold>{`🤖 joy-bot 자동화${s.ghAccount === ACCOUNT ? `  ·  ✅ ${ACCOUNT}` : ''}`}</Text>
              <Text color="subtle">{`🕒 ${new Date(s.readAt).toTimeString().slice(0, 5)}`}</Text>
            </Box>
            {rows.length === 0 ? <Text color="subtle">없음</Text> : <Table ui={ui} avail={outer - 4} cols={COLS} rows={rows} />}
            {warnings.map(w => (
              <Text key={w.text} color={w.color} bold={w.bold} wrap="truncate-end">
                {w.text}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
