// joy-progress: joylangcenter 세션 입력창 위에 joy-bot 자동화 상태를 보여 준다.
//   - 자동화별 마지막 실행·결과·다음 실행, state/<이름>-failed 실패 표시(사람이 지워야 다음 실행)
//   - 미커밋 변경 경고(새 글 반영 worker 가 시작 확인에서 실패한다), gh 계정(커밋·푸시는 johnycho)
//   - 입력창 위 표는 경고(실패 표시·미커밋·gh 계정·조회 실패)가 있거나 실행 중이거나 고정했을 때만 보인다
//   - /bot-status [--pin|--off|--help]: 자동화·경고를 대화창에 출력하거나 입력창 위에 고정
//   - 선택지 질문·계획 승인 창이 떠 있는 동안 대기 줄과 운영체제 알림
// Orca·상태 파일·git 은 읽기만 한다.
//   - 작업용 경로의 초안(작업 지시서·커밋 메시지·Jira·Confluence·메시지·마크다운)을 실행 기록 아래 카드로
//   - 받은 메시지(하위 에이전트·다른 세션)를 접힌 한 줄 대신 펼친 카드로, 리뷰 형식이 아닌 하위 에이전트 결과는 실행 기록 아래 카드로
import { atom, read, update } from 'claude-code'
import { CardRule } from './markdown'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { AgentResult, AutomationRow, JoyState, SpawnedAgent } from '../types'
import { isPrintedOutput, runStatus } from './status-command'
import { AnswerDraftCard, BlockedCard, DraftCard, addDraft, bashDrafts, blockedReason, callNeedsCard, draftsFromText, draftsFromToolCall, inputDraft, parseAnswerDrafts } from './drafts'
import type { DraftDoc } from './drafts'
import { AgentResultCard, FindingsCard, IncomingCard, parseAgentResult, parseFindings, parseIncoming } from './messages'
import { BoardHeader, buttonsWidth } from './header'
import { EMPTY, Table, cellWidth, fitBoxWidth } from './table'
import type { Cell, Col, Part, Ui } from './table'
import { COPIED_MS, keyOf, withCopyButtons } from './copy'
import type { CopiedState } from './copy'

type Dollar = EngineInterface

const REFRESH_MS = 60_000
const FRAME_MS = 120
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const ACCOUNT = 'johnycho'

const joy = atom({ plugin: 'joy-progress', key: 'joy' } as const, null, { shape: 'joy-1' })
const waiting = atom({ plugin: 'joy-progress', key: 'waiting' } as const, '')
const tick = atom({ plugin: 'joy-progress', key: 'tick' } as const, 0)
// 이 세션이 표를 보일 세션인지. 입력창 위 영역은 session.start 가 끝나기 전에 처음 그려지므로, 그리는 쪽이 이 값을 읽어 두어야 판정이 끝날 때 다시 그려진다
const active = atom({ plugin: 'joy-progress', key: 'active' } as const, false)
/** /bot-status --pin 으로 고정했으면 빈 문자열이 아닌 값 */
const pin = atom({ plugin: 'joy-progress', key: 'pin' } as const, '')
/** 경고·실행 중이라 저절로 보이는 표를 [✖️] 로 숨겼는지(이 세션). /bot-status 를 실행하면 다시 보인다 */
const bandHidden = atom({ plugin: 'joy-progress', key: 'bandHidden' } as const, false)
// [↻] 을 누른 뒤 다시 읽는 중인지
const refreshBusy = atom({ plugin: 'joy-progress', key: 'refreshBusy' } as const, false)

// 리뷰 형식이 아닌 하위 에이전트 결과(실행 기록 아래 카드)와, 백그라운드 결과를 원래 실행 기록에 붙이려고 둔 하위 에이전트 id → tool_use_id
const agentResults = atom({ plugin: 'joy-progress', key: 'agentResults' } as const, [] as AgentResult[], { shape: 'agentResults-1' })
const spawned = atom({ plugin: 'joy-progress', key: 'spawned' } as const, [] as SpawnedAgent[])
// 작업용 경로의 초안(작업 지시서·커밋 메시지·Jira·Confluence·메시지·마크다운). 같은 파일은 최신 것만
const docs = atom({ plugin: 'joy-progress', key: 'docs' } as const, [] as DraftDoc[], { shape: 'docs-1' })
// 방금 복사한 카드: 버튼 글자를 잠깐 ✓ 복사됨 으로 바꿔 보인다
const copiedCard = atom({ plugin: 'joy-progress', key: 'copiedCard' } as const, null as CopiedState)

async function saveAgentResult($: EngineInterface, a: { toolUseId: string; type: string; description: string }, text: string): Promise<void> {
  // 리뷰 형식(## Critical …)도 이 mod 에는 리뷰 카드가 따로 없으므로 결과 카드로 전부 펼친다
  if (!text.trim()) return
  const one: AgentResult = { ...parseAgentResult(text), toolUseId: a.toolUseId, type: a.type || 'agent', description: a.description, at: await $.clock.now() }
  await update($, agentResults, list => [...list.filter(o => o.toolUseId !== a.toolUseId), one].slice(-20))
}

// ---------------------------------------------------------------- 읽기·해석 (순수 함수)

/** Orca JSON 은 문자열 안에 제어 문자가 그대로 들어 있을 때가 있어, 공백으로 바꾼 뒤 읽는다. */
export function parseLoose(text: string): unknown {
  return JSON.parse(text.replace(/[\u0000-\u001f]/g, ' '))
}

/**
 * 마지막 실행 상태를 표시용 칸으로 바꾼다. 설명 없이 읽히도록 이모지 뒤에 뜻을 적고, 사유가 있으면 붙인다.
 *
 * <p>실행 중은 고정 글자로 그린다: 자동화 세션도 이 폴더에서 돌아, 계속 다시 그리면 Orca 가 화면이 멈추길 기다린다.
 */
export function statusCell(status: string, note: string): Part {
  if (/^(completed|succeeded|success|done)$/.test(status)) return { text: '✅ 완료', color: 'success' }
  if (status === 'skipped_precheck') {
    const why = skipReason(note)
    return { text: `⏭️ 건너뜀${why ? `: ${why}` : ''}`, color: 'subtle' }
  }
  if (FAILED.test(status)) {
    const why = failReason(note)
    return { text: `❌ 실패${why ? `: ${why}` : ''}`, color: 'error', bold: true }
  }
  if (isRunningStatus(status)) return { text: RUNNING_MARK, color: 'suggestion', bold: true }
  return status ? { text: status, color: 'subtle' } : EMPTY
}

/** 실행 전 확인(precheck)이 남긴 영어·내부 문구를 사람이 읽는 말로. 모르는 문구는 그대로 둔다 */
const SKIP_REASONS: [RegExp, string][] = [
  [/^no new post\b/, '새 글 없음'],
  [/^new: none\b/, '새 문의 없음'],
  [/^a run is in progress or unverified/, '이전 실행이 아직 진행 중이거나 확인 전'],
  [/^last run failed/, '이전 실패 표시가 남아 있음'],
  [/^rss read failed/, '네이버 RSS 를 읽지 못함'],
  [/^ORCA_QUOTA_ROUTE_FALLBACK$/, 'Claude 한도 초과로 Codex 대체 실행에 넘김'],
]

export function skipReason(note: string): string {
  const text = note.trim()
  for (const [re, label] of SKIP_REASONS) if (re.test(text)) return label
  return text
}

/** 실패 사유(Orca·Claude 가 남긴 영어 오류)를 사람이 읽는 말로. 모르는 문구는 그대로 둔다 */
const FAIL_REASONS: [RegExp, string][] = [
  [/hit its weekly limit/i, 'Claude 주간 사용 한도 초과'],
  [/hit its daily limit/i, 'Claude 일일 사용 한도 초과'],
  [/hit its .*limit/i, 'Claude 사용 한도 초과'],
  [/^Cancelled before Orca saw it finish/i, '도중에 중단됨(완료 여부 모름)'],
  [/SSL certificate/i, '인터넷 연결 문제(보안 인증서 오류)'],
  [/Can't reach the API server|ENOTFOUND|Unable to connect to API/i, '인터넷 연결 문제(서버 접속 안 됨)'],
  [/^Precheck exited with code (\d+)/i, '실행 전 점검 스크립트 오류(코드 $1)'],
  [/timed? ?out/i, '시간 초과'],
]

export function failReason(note: string): string {
  const text = note.trim()
  for (const [re, label] of FAIL_REASONS) {
    const m = text.match(re)
    if (m) return label.replace('$1', m[1] ?? '')
  }
  return text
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

/** 다음 실행 시각을 "오늘 13:40"·"내일 09:00"·"12/28(월) 09:00" 으로 적는다(날짜 없이 시각만 두지 않는다). */
export function when(ms: number | null, now: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const hm = d.toTimeString().slice(0, 5)
  const today = new Date(now)
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  if (today.toDateString() === d.toDateString()) return `오늘 ${hm}`
  if (tomorrow.toDateString() === d.toDateString()) return `내일 ${hm}`
  return `${d.getMonth() + 1}/${d.getDate()}(${DAYS[d.getDay()]}) ${hm}`
}

/** 대체 자동화 이름 꼬리: "<원본> (Codex 대체)" (inbound-rules automation_specs.fallback_name) */
const FALLBACK = / \((?:Codex|Claude) 대체\)$/
const FALLBACK_TITLE = '└ Codex 대체 실행'
const FALLBACK_PERIOD = 'Claude 한도 초과 시'

/** Orca 자동화 이름이 대체 자동화("… (Codex 대체)")인지 */
export function isFallbackName(name: string): boolean {
  return FALLBACK.test(name)
}

const DOW: Record<string, string> = { MO: '월', TU: '화', WE: '수', TH: '목', FR: '금', SA: '토', SU: '일' }
const two = (n: string | number) => String(n).padStart(2, '0')

function daysText(days: string[]): string {
  const s = days.join(',')
  if (s === '월,화,수,목,금') return '평일'
  if (days.length === 7) return '매일'
  return `매주 ${days.join('·')}`
}

/** Orca 주기(cron 5칸·RRULE)를 "10분마다"·"매주 월 09:00"·"평일 07:30·16:30" 처럼 적는다. 읽지 못하면 빈 문자열. */
export function periodText(rule: string): string {
  const r = rule.trim()
  if (!r) return ''
  if (r.startsWith('FREQ=')) {
    const f = Object.fromEntries(r.split(';').map(kv => kv.split('=') as [string, string]))
    const hm = f.BYHOUR !== undefined && f.BYMINUTE !== undefined ? f.BYHOUR.split(',').map(h => `${two(h)}:${two(f.BYMINUTE ?? 0)}`).join('·') : ''
    if (f.FREQ === 'WEEKLY' && f.BYDAY && hm) return `${daysText(f.BYDAY.split(',').map(d => DOW[d] ?? d))} ${hm}`
    if (f.FREQ === 'DAILY' && hm) return `매일 ${hm}`
    return ''
  }
  const parts = r.split(/\s+/)
  if (parts.length !== 5) return ''
  const [mi, ho, dom, mon, dow] = parts as [string, string, string, string, string]
  if (dom !== '*' || mon !== '*') return ''
  if (ho === '*' && dow === '*') {
    if (mi === '*') return '1분마다'
    const step = mi.match(/^(?:\*|\d+-\d+)\/(\d+)$/)
    if (step) return `${step[1]}분마다`
    return ''
  }
  const names = ['일', '월', '화', '수', '목', '금', '토']
  let days = ''
  if (dow === '*') days = '매일'
  else if (dow === '1-5') days = '평일'
  else if (/^\d(,\d)*$/.test(dow)) days = daysText(dow.split(',').map(d => names[Number(d) % 7] ?? d))
  else return ''
  if (/^\d+$/.test(mi) && /^\d+(,\d+)*$/.test(ho)) return `${days} ${ho.split(',').map(h => `${two(h)}:${two(mi)}`).join('·')}`
  const range = ho.match(/^(\d+)-(\d+)$/)
  if (/^\d+$/.test(mi) && range) return `${days} ${range[1]}~${range[2]}시 매시`
  return ''
}

/** Orca 실행 기록 한 건(필요한 칸만) */
export type RunRec = { status?: string; error?: string | null; createdAt?: number | null; precheckResult?: { stdout?: string } | null }

/** 대체 실행 자동화는 최근 실행을 이만큼 읽어, 건너뜀 뒤에 가려진 완료·실패를 찾는다 */
const FALLBACK_SCAN = 40

/**
 * 대체 실행 줄에 보일 실행. 원본의 마지막 실행 뒤에 대체 실행이 실제로 돈(건너뛰지 않은) 기록이 있으면 그것을,
 * 없으면 가장 최근 실행을 보인다. 원본이 실패해 대체 실행이 일을 끝낸 뒤 매시 건너뛰어도 "완료"가 가려지지 않게 한다.
 */
export function shownFallbackRun(runs: RunRec[], origin: RunRec | undefined): RunRec | undefined {
  const since = origin?.createdAt ?? null
  const worked = runs.find(r => r.status !== 'skipped_precheck')
  if (worked && since !== null && (worked.createdAt ?? 0) > since) return worked
  return runs[0]
}

/** 결과 칸에 붙일 사유: 건너뜀이면 precheck 첫 줄, 실패면 오류 */
export function noteOf(r: RunRec | undefined): string {
  const status = r?.status ?? ''
  if (status === 'skipped_precheck') return (r?.precheckResult?.stdout ?? '').trim().split('\n')[0] ?? ''
  return FAILED.test(status) ? r?.error ?? '' : ''
}

/** 표 순서: 대체 실행 자동화는 원본 바로 아래에 둔다. */
export function orderRows(rows: AutomationRow[]): AutomationRow[] {
  const main = rows.filter(a => !isFallbackName(a.name))
  const fb = rows.filter(a => isFallbackName(a.name))
  const out: AutomationRow[] = []
  for (const a of main) {
    out.push(a)
    out.push(...fb.filter(f => f.name.replace(FALLBACK, '') === a.name))
  }
  out.push(...fb.filter(f => !out.includes(f)))
  return out
}

/** 표 한 줄의 자동화·주기 칸 글자 */
export function nameCells(a: AutomationRow): { title: string; period: string } {
  if (isFallbackName(a.name)) return { title: FALLBACK_TITLE, period: FALLBACK_PERIOD }
  return { title: a.name, period: periodText(a.rrule ?? '') || '—' }
}

const FAILED = /fail|error|timeout|cancel/
const RUNNING_WORDS = /run|dispatch|pending|queued|start/
/** 실행 중 상태인지. dispatch_failed 처럼 실패 낱말이 함께 있으면 실패로 본다 */
export function isRunningStatus(status: string): boolean {
  return RUNNING_WORDS.test(status) && !FAILED.test(status)
}
const RUNNING_MARK = '⏳ 실행 중'
/** 고정 화면의 실행 중 모래시계가 바뀌는 간격(프레임 수). 120ms × 8 ≈ 1초 */
export const SPIN_EVERY = 8

/** 실행 중 칸 글자. 움직이게 하면(고정 화면) 프레임마다 ⏳·⌛ 를 번갈아 쓴다 */
export function runningText(frame: number | undefined): string {
  return frame === undefined ? RUNNING_MARK : `${frame % 2 === 0 ? '⏳' : '⌛'} 실행 중`
}

/**
 * 이번 프레임에 다시 그릴지. 선택 대기·새로고침 중이면 매 프레임, 고정 화면에 실행 중인 자동화가 있으면 SPIN_EVERY 프레임마다.
 * 고정하지 않은 화면은 실행 중이어도 다시 그리지 않는다: 자동화 세션도 이 폴더에서 돌아, 계속 다시 그리면 Orca 가 화면이 멈추길 기다린다(자동화 세션은 고정하지 않는다).
 */
export function frameDue(o: { waiting: boolean; busy: boolean; pinned: boolean; running: boolean; count: number }): boolean {
  if (o.waiting || o.busy) return true
  return o.pinned && o.running && o.count % SPIN_EVERY === 0
}

/** 실행 중인 자동화가 있는지 */
export function isRunning(s: JoyState): boolean {
  return s.automations.some(a => isRunningStatus(a.status))
}

/** 사람이 볼 경고 줄. 없으면 빈 배열(평소에는 입력창 위 표를 숨긴다). */
export function warningsOf(s: JoyState): Part[] {
  const out: Part[] = []
  for (const f of s.failed) out.push({ text: `🚩 ${f}: 실패 표시가 남아 있어 다음 실행을 건너뜁니다(원인을 확인한 뒤 파일을 지워야 다시 돕니다)`, color: 'error', bold: true })
  if (s.dirty > 0) out.push({ text: `❗ 미커밋 변경 ${s.dirty}개: 커밋·푸시 전까지 네이버 새 글 반영 worker 가 시작 확인에서 실패합니다`, color: 'warning', bold: true })
  if (s.ghAccount && s.ghAccount !== ACCOUNT) out.push({ text: `🔑 gh 계정 ${s.ghAccount}: 커밋·푸시 전에 ${ACCOUNT} 로 전환이 필요합니다`, color: 'warning' })
  // 조회 실패가 여럿이면 한 줄에 하나씩
  for (const err of s.error.split('\n').filter(Boolean)) out.push({ text: `⚠️ 조회 실패 ${err}`, color: 'warning' })
  return out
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
    type A = { id: string; name: string; enabled: boolean; rrule?: string | null; lastRunAt?: number | null; nextRunAt?: number | null; bot?: { botId?: string } }
    const list = parseLoose((await run($, ['orca', 'automations', 'list', '--json'])).out) as { result?: { automations?: A[] } }
    const mine = (list.result?.automations ?? []).filter(x => x.bot?.botId === bot.id)
    const runsOf = new Map<string, RunRec[]>()
    for (const a of mine) {
      try {
        const limit = isFallbackName(a.name) ? FALLBACK_SCAN : 1
        const runs = parseLoose((await run($, ['orca', 'automations', 'runs', '--id', a.id, '--limit', String(limit), '--json'])).out) as { result?: { runs?: RunRec[] } | RunRec[] }
        const res = runs.result
        runsOf.set(a.name, Array.isArray(res) ? res : res?.runs ?? [])
      } catch {
        runsOf.set(a.name, [])
      }
    }
    for (const a of mine) {
      const runs = runsOf.get(a.name) ?? []
      const origin = isFallbackName(a.name) ? (runsOf.get(a.name.replace(FALLBACK, '')) ?? [])[0] : undefined
      const shown = isFallbackName(a.name) ? shownFallbackRun(runs, origin) : runs[0]
      const status = shown?.status ?? ''
      const lastRunAt = shown && shown !== runs[0] ? shown.createdAt ?? a.lastRunAt ?? null : a.lastRunAt ?? null
      automations.push({ name: a.name, enabled: a.enabled, rrule: a.rrule ?? '', lastRunAt, nextRunAt: a.nextRunAt ?? null, status, note: noteOf(shown).slice(0, 60) })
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
    automations: orderRows(automations),
    failed,
    dirty: git.out.split('\n').filter(l => l.trim()).length,
    ghAccount: activeAccount(`${gh.stdout}\n${gh.stderr}`),
    readAt: await $.clock.now(),
    error: errors.join('\n'),
  }
  await update($, joy, () => value)
}

// ---------------------------------------------------------------- 등록

const COLS: Col[] = [
  { title: '자동화', width: 26, min: 12 },
  { title: '주기', width: 18, min: 8, drop: 3 },
  { title: '마지막 실행', width: 11, min: 8, drop: 2 },
  { title: '결과', width: 30, min: 10 },
  { title: '다음 실행', width: 15, min: 10, drop: 1 },
]

function JoyView({ ui, s, avail, onRefresh, onClose, busy, frame, spin }: { ui: Ui; s: JoyState; avail: number; onRefresh: () => void; onClose?: () => void; busy?: boolean; frame?: number; spin?: boolean }) {
  const { Box, Text } = ui
  const now = s.readAt
  const rows: Cell[][] = s.automations.map(a => {
    const n = nameCells(a)
    const isFallback = isFallbackName(a.name)
    return [
    { text: `${a.enabled ? '' : '⏸ '}${n.title}`, bold: !isFallback, color: a.enabled && !isFallback ? undefined : 'subtle' },
    { text: n.period, color: 'subtle' },
    { text: ago(a.lastRunAt, now), color: 'subtle' },
    isRunningStatus(a.status) && spin ? { ...statusCell(a.status, a.note), text: runningText(frame ?? 0) } : statusCell(a.status, a.note),
    { text: when(a.nextRunAt, now), color: 'subtle' },
    ]
  })
  // 경고(실패 표시·미커밋·gh 계정·조회 실패 각 줄)는 이 표에 늘 함께 보인다
  const warnings = warningsOf(s)
  const title = `🤖 joy-bot 자동화${s.ghAccount === ACCOUNT ? `  ✅ ${ACCOUNT}` : ''}`
  // 넓은 화면에서는 내용(표·머리글) 폭에서 멈추고, 좁으면 화면 폭에 맞춘다. 경고 줄은 그 폭 안에서 줄바꿈한다
  const outer = fitBoxWidth(avail, [{ cols: COLS, rows }], [cellWidth(title) + buttonsWidth(Boolean(onClose)) + 1])
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={warnings.length > 0 ? 'warning' : 'claude'} paddingLeft={1} width={outer}>
      <BoardHeader ui={ui} title={title} onRefresh={onRefresh} onClose={onClose} busy={busy} frame={frame} />
      <CardRule ui={ui} width={outer - 3} />
      <Box flexDirection="column" gap={1} marginTop={1}>
      {rows.length === 0 ? <Text color="subtle">없음</Text> : <Table ui={ui} avail={outer - 3} cols={COLS} rows={rows} ruleBefore={s.automations.map(a => !isFallbackName(a.name))} />}
      {warnings.map(w => (
        <Text key={w.text} color={w.color} bold={w.bold} wrap="wrap">
          {w.text}
        </Text>
      ))}
      </Box>
    </Box>
  )
}

/** 명령 이름과 보여 주는 것 */
const STATUS_COMMAND = 'bot-status'
const STATUS_WHAT = 'joy-bot 자동화'

/** /bot-status 의 기록용 요약(마크다운). 화면에는 출력 카드·입력창 위 훅이 표를 그린다. */
async function summary($: Dollar): Promise<string> {
  const s = await read($, joy)
  if (!s) return '읽는 중입니다.'
  const out: string[] = ['| 자동화 | 주기 | 마지막 실행 | 결과 | 다음 실행 |', '|---|---|---|---|---|']
  for (const a of s.automations) out.push(`| ${nameCells(a).title} | ${nameCells(a).period} | ${ago(a.lastRunAt, s.readAt)} | ${statusCell(a.status, a.note).text} | ${when(a.nextRunAt, s.readAt)} |`)
  const w = warningsOf(s)
  if (w.length > 0) out.push('', w.map(x => `- ${x.text}`).join('\n'))
  return out.join('\n').trim()
}

function inside(cwd: string, root: string): boolean {
  return cwd === root || cwd.startsWith(`${root}/`)
}

/** 이 세션이 이 mod 가 동작할 폴더에서 열렸는지 */
async function isActiveSession($: EngineInterface): Promise<boolean> {
  return inside(await $.session.cwd(), `${(await $.env.get('HOME')) ?? ''}/Documents/joylangcenter`)
}

/** slp-trend 호 원고(issue.json: topic·area·why·summary·evidence·clinical·caution·questions)를 마크다운으로. 아니면 null. */
export function trendIssueMarkdown(text: string): { title: string; body: string } | null {
  type Paper = { title?: string; url?: string; authors?: string; journal?: string; year?: string | number; design?: string; participants?: string; finding?: string }
  let o: { topic?: string; area?: string; why?: string; summary?: string[]; evidence?: Paper[]; clinical?: string[]; caution?: string[]; questions?: string[] }
  try {
    o = JSON.parse(text) as typeof o
  } catch {
    return null
  }
  if (!o.topic || !Array.isArray(o.evidence)) return null
  const list = (xs?: string[]) => (xs ?? []).map(x => `- ${x}`)
  const body = [
    `🏷 ${o.area ?? ''}`,
    '',
    o.why ?? '',
    '',
    '## 3줄 요약',
    ...list(o.summary),
    '',
    '## 근거',
    ...o.evidence.map((p, i) => [`${i + 1}. ${p.url ? `[${p.title ?? ''}](${p.url})` : p.title ?? ''}`, `   ${[p.authors, p.journal, p.year].filter(Boolean).join(', ')}`, ...(p.design || p.participants ? [`   ${[p.design, p.participants].filter(Boolean).join(', ')}`] : []), `   → ${p.finding ?? ''}`].join('\n')),
    '',
    '## 임상 적용 포인트',
    ...list(o.clinical),
    '',
    '## 읽을 때 주의할 점',
    ...list(o.caution),
    '',
    '## 케이스 스터디 토론',
    ...(o.questions ?? []).map((q, i) => `${i + 1}. ${q}`),
  ].join('\n')
  return { title: o.topic, body }
}


/** [↻]: 바로 진행 중 표시 → 다시 읽고 → 결과 안내. 이미 돌고 있으면 또 돌리지 않는다. */
async function manualRefresh($: EngineInterface): Promise<void> {
  if (await read($, refreshBusy)) return
  await update($, refreshBusy, () => true)
  // 결과 알림은 띄우지 않는다(표가 다시 그려진다)
  try {
    await refresh($)
  } catch {
    // 읽지 못하면 이전 표를 그대로 둔다
  } finally {
    await update($, refreshBusy, () => false)
  }
}

/** 이 세션이 이 mod 가 동작할 세션인지(session.start 가 정한다) */
let isActive = false
let recovered = false

/** 모듈을 다시 불러오면(파일 수정) 모듈 변수는 비고 session.start 는 다시 오지 않으므로, 처음 쓸 때 세션 폴더로 다시 정한다. */
async function recover($: EngineInterface): Promise<void> {
  if (isActive || recovered) return
  recovered = true
  const home = (await $.env.get('HOME')) ?? ''
  root = `${home}/Documents/joylangcenter`
  botDir = `${home}/.orca/bots/joy-bot`
  const cwd = await $.session.cwd()
  isActive = cwd === root || cwd.startsWith(`${root}/`)
}

/**
 * 주기 조회·애니메이션 타이머. session.start 가 걸고, 모듈을 다시 불러온 세션(이번 로드에서 session.start 가 돌지 않음)은
 * 처음 그리거나 명령·도구를 실행할 때 한 번 건다. 두 번 걸리지 않게 이 로드에서 걸었는지 기억한다.
 */
let timers: Timer[] = []
let timersStarted = false

function stopTimers(): void {
  for (const t of timers) t.cancel()
  timers = []
  timersStarted = false
}

/** 이 세션이 이 mod 의 세션인데 이번 로드에서 타이머가 없으면 건다 */
function ensureTimers($: EngineInterface): void {
  if (!timersStarted && isActive) startTimers($)
}

let frameCount = 0

function startTimers($: EngineInterface): void {
  stopTimers()
  timersStarted = true
  timers.push($.clock.every(REFRESH_MS, () => void refresh($)))
  timers.push(
    $.clock.every(FRAME_MS, async () => {
      // 선택 대기 줄·새로고침 중이면 매 프레임, 고정 화면에 실행 중인 자동화가 있으면 약 1초마다 다시 그린다(frameDue). 새로고침은 금방 끝나 Orca 입력 대기 판정을 막지 않는다
      frameCount = (frameCount + 1) % (SPIN_EVERY * 1000)
      const s = await read($, joy)
      const due = frameDue({ waiting: (await read($, waiting)) !== '', busy: await read($, refreshBusy), pinned: (await read($, pin)) !== '', running: Boolean(s) && isRunning(s as JoyState), count: frameCount })
      if (due) await update($, tick, n => (n + 1) % 1000)
    }),
  )
}

/** 지금 세션이 이 mod 가 동작할 세션인지: 모듈을 다시 불러왔으면 세션 폴더로 다시 판단한다. 판단할 수 없으면 false */
async function isActiveNow($: Parameters<typeof recover>[0]): Promise<boolean> {
  try {
    await recover($)
  } catch {
    return false
  }
  return isActive
}

/** 그린 결과의 카드마다 제목 줄 오른쪽에 복사 버튼을 붙인다(누르면 카드 글 전체를 그 화면 클립보드로). */
async function withCopy($: Dollar, e: unknown, out: unknown): Promise<any> {
  try {
    const copied = await read($, copiedCard)
    return withCopyButtons(
      $.ui.resolve(e as never),
      out,
      (text, surface) => {
        const key = keyOf(text)
        // 결과를 버튼 글자(잠깐)와 알림으로 보인다
        void $.ui
          .copy({ text, ...(surface ? { surface } : {}) } as never)
          .then(async r => {
            await update($, copiedCard, () => ({ key, ok: Boolean(r.isCopied) }))
            $.ui.toast(r.isCopied ? `⧉ 카드 글을 복사했습니다 (${text.split('\n').length}줄)` : `복사하지 못했습니다: ${r.reason ?? '알 수 없음'}`)
            $.clock.after(COPIED_MS, () => void update($, copiedCard, c => (c?.key === key ? null : c)))
          })
          .catch(err => $.ui.toast(`복사하지 못했습니다: ${String(err)}`))
      },
      copied,
    )
  } catch {
    return out
  }
}

export const register: Register = on => {

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const home = (await $.env.get('HOME')) ?? ''
    root = `${home}/Documents/joylangcenter`
    botDir = `${home}/.orca/bots/joy-bot`
    isActive = e.cwd === root || e.cwd.startsWith(`${root}/`)
    await update($, active, () => isActive)
    stopTimers()
    if (!isActive) return result
    await update($, waiting, () => '')
    await $.command.register({
      name: STATUS_COMMAND,
      description: 'joy-bot 자동화(마지막·다음 실행·결과)와 경고를 대화창에 출력한다. --pin 이면 입력창 위 고정, --off 해제',
      argumentHint: '[--pin|--off|--help]',
    })
    void refresh($)
    startTimers($)
    return result
  })

  // 자기 레포 세션이 아니면 다음 mod 에 넘긴다.
  // 다시 불러온 직후 session.start 가 끝나기 전이면 isActive 가 비어 있어 세션 폴더로 직접 판단한다.
  on('command.run', { command: STATUS_COMMAND }, async ($, e, next) => {
    await recover($)
    ensureTimers($)
    if (!(isActive || (await isActiveSession($)))) return next(e)
    // [✖️] 로 숨긴 표는 상태 명령을 실행하면 다시 보인다
    await update($, bandHidden, () => false)
    return runStatus(STATUS_COMMAND, STATUS_WHAT, e.args, {
      setPinned: async isOn => void (await update($, pin, () => (isOn ? 'auto' : ''))),
      refresh: () => refresh($),
      summary: () => summary($),
      ask: (question, options) => $.ui.ask(question, options),
    })
  })

  on('tool.call', async ($, e, next) => {
    await recover($)
    ensureTimers($)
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
    const ran = await next(e)
    if (e.tool === 'Agent' && ran.deny === undefined) {
      // 백그라운드로 띄운 호출의 결과는 시작 안내라서 끝난 결과(completed)만 본다. 백그라운드 결과는 agent.report 가 붙인다
      const status = (ran.result as { status?: string } | undefined)?.status
      if (status === undefined || status === 'completed') await saveAgentResult($, { toolUseId: e.tool_use_id, type: e.subagent_type ?? 'agent', description: e.description }, ran.text ?? '')
    }
    if (ran.deny === undefined && !ran.isError && (e.tool === 'Write' || e.tool === 'Read' || e.tool === 'Edit' || e.tool === 'Bash')) {
      const readText = e.tool === 'Read' ? (ran.result as { file?: { content?: unknown } } | undefined)?.file?.content : undefined
      const found = await draftsFromToolCall({ ...(e as unknown as Record<string, unknown>), tool: e.tool, readText: typeof readText === 'string' ? readText : undefined }, p => $.fs.read(p), (await $.env.get('HOME')) ?? '')
      for (const d of found) {
        const one: DraftDoc = { ...d, toolUseId: e.tool_use_id, at: await $.clock.now() }
        await update($, docs, list => addDraft(list, one))
      }
      const text = e.tool === 'Write' ? e.content : typeof readText === 'string' ? readText : ''
      const issue = (e.tool === 'Write' || e.tool === 'Read') && /\.json$/i.test(e.file_path) ? trendIssueMarkdown(text) : null
      if (issue && (e.tool === 'Write' || e.tool === 'Read')) {
        const one: DraftDoc = { kind: 'markdown', icon: '📰', label: '트렌드 호 초안', path: e.file_path, file: e.file_path.split('/').pop() ?? e.file_path, title: issue.title, body: issue.body, toolUseId: e.tool_use_id, at: await $.clock.now() }
        await update($, docs, list => addDraft(list, one))
      }
    }
    const command = e.tool === 'Bash' ? e.command : ''
    // git 상태·계정·자동화·실패 표시가 바뀌는 명령 뒤에만 다시 읽는다(파일 편집마다 orca 를 부르지 않게)
    if (/git\s|gh\s+auth|orca\s+automations|-failed/.test(command)) void refresh($)
    return ran
  })


  // 상태판·자동화 패널·상태 출력에는 복사 버튼을 붙이지 않는다
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // 이 mod 가 생기기 전부터 열려 있던 세션처럼 session.start 가 이 판정을 남기지 못했으면 세션 폴더로 다시 판단한다
    if (!((await read($, active)) || (await isActiveNow($))) || e.props.hasSurvey) return next(e)
    ensureTimers($)
    const s = await read($, joy)
    const wait = await read($, waiting)
    const frame = await read($, tick)
    // 평소에는 숨기고, 고정했거나 경고가 있거나 실행 중일 때만 보인다(고정하지 않았으면 두 절 모두)
    const isPinned = (await read($, pin)) !== ''
    // 고정했으면 아직 읽기 전(s 없음)이어도 보드 자리를 그린다(읽는 중 표시)
    const show = isPinned || (Boolean(s) && (warningsOf(s as JoyState).length > 0 || isRunning(s as JoyState)) && !(await read($, bandHidden)))
    if (!show && !wait) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    return (
      <Box flexDirection="column" gap={1} marginTop={1}>
        {wait && (
          <Text color="warning" bold wrap="truncate-end">
            {`${SPINNER[frame % SPINNER.length] ?? ''} ⏸️ ${wait}  Claude 가 답을 기다립니다`}
          </Text>
        )}
        {show && !s && (
          <Box flexDirection="column" borderStyle="round" borderColor="claude" paddingLeft={1} width={fitBoxWidth(Math.max(40, e.props.bodyColumns), [], [cellWidth('🤖 joy-bot 자동화') + buttonsWidth(true) + 1])}>
            <BoardHeader ui={ui} title="🤖 joy-bot 자동화" onRefresh={() => void manualRefresh($)} busy={await read($, refreshBusy)} frame={frame} onClose={() => void update($, pin, () => '')} />
            <CardRule ui={ui} width={36} />
            <Text color="subtle">읽는 중…</Text>
          </Box>
        )}
        {show && s && <JoyView ui={ui} s={s} avail={Math.max(40, e.props.bodyColumns)} onRefresh={() => void manualRefresh($)} busy={await read($, refreshBusy)} frame={frame} spin={isPinned} onClose={() => void (isPinned ? update($, pin, () => '') : update($, bandHidden, () => true))} />}
      </Box>
    )
  })

  // /bot-status 결과 자리에 테두리 표로 그린다(상태가 바뀌면 다시 그림)
  // 상태판·자동화 패널·상태 출력에는 복사 버튼을 붙이지 않는다
  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    if (e.props.command !== STATUS_COMMAND || e.props.isErrored || !isPrintedOutput(e.props.text)) return next(e)
    const s = await read($, joy)
    if (!s) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    return (
      <Box marginY={1}>
        <JoyView ui={ui} s={s} avail={Math.max(40, (e.viewport?.columns ?? 120) - 2)} onRefresh={() => void manualRefresh($)} busy={await read($, refreshBusy)} frame={await read($, tick)} />
      </Box>
    )
  })

  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (isActive && r.agentId) {
      const one: SpawnedAgent = { agentId: r.agentId, toolUseId: e.tool_use_id, type: e.subagentType, description: e.description }
      await update($, spawned, list => [...list.filter(a => a.agentId !== one.agentId), one].slice(-50))
    }
    return r
  })

  on('agent.report', async ($, e, next) => {
    const out = await next(e)
    if (!isActive || e.status !== 'completed') return out
    const a = (await read($, spawned)).find(x => x.agentId === e.agentId)
    if (a) await saveAgentResult($, { toolUseId: a.toolUseId, type: a.type, description: a.description ?? '' }, e.text)
    return out
  })

  // 리뷰 형식이 아닌 하위 에이전트 결과와 초안을 그 실행 기록 아래 카드로 보여 준다
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => await withCopy($, e, await (async () => {
    const isMcp = e.props.tool.startsWith('mcp__') || e.props.tool === 'SendMessage'
    const blocked = blockedReason(e.props.isErrored, e.props.output)
    if (!/^(Agent|Write|Read|Edit|MultiEdit|Bash|ReportFindings)$/.test(e.props.tool) && !isMcp && !blocked) return next(e)
    // 실행 전(권한 확인 중)에도 보낼 글을 볼 수 있게 Bash·MCP 의 초안은 실행 중에도 그린다
    if ((e.props.isRunning && !(e.props.tool === 'Bash' || isMcp)) || !(await read($, active))) return next(e)
    const id = e.props.tool_use_id
    const r = e.props.tool === 'Agent' ? (await read($, agentResults)).find(x => x.toolUseId === id) : undefined
    const ds = e.props.tool === 'Agent' ? [] : (await read($, docs)).filter(x => x.toolUseId === id)
    const command = (e.props.input as { command?: unknown } | undefined)?.command
    const out = e.props.output as { stdout?: unknown } | string | undefined
    const stdout = typeof out === 'string' ? out : typeof out?.stdout === 'string' ? out.stdout : ''
    const findings = e.props.tool === 'ReportFindings' ? parseFindings(e.props.input) : null
    const answers = isMcp
      ? [inputDraft(e.props.tool, e.props.input)].filter(x => x !== null)
      : typeof command === 'string' && e.props.tool === 'Bash'
        ? await bashDrafts(command, e.props.isRunning ? '' : stdout, p => $.fs.read(p), (await $.env.get('HOME')) ?? '')
        : []
    if (!r && ds.length === 0 && answers.length === 0 && !findings && !blocked) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const width = Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const row = await next(e)
    return (
      <Box flexDirection="column">
        {row}
        {r && <AgentResultCard ui={ui} r={r} width={width} />}
        {blocked && <BlockedCard ui={ui} reason={blocked} />}
        {findings && <FindingsCard ui={ui} level={findings.level} findings={findings.findings} width={width} />}
        {answers.map((d, i) => (
          <AnswerDraftCard key={`answer-${String(i)}`} ui={ui} d={d} width={width} />
        ))}
        {ds.map(d => (
          <DraftCard key={d.path || d.toolUseId} ui={ui} d={d} width={width} />
        ))}
      </Box>
    )
  })()))

  // 읽기·짧은 명령이 한 줄로 접히는 묶음 가운데 카드가 붙을 호출이 있으면 묶음을 펼친다
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => await withCopy($, e, await (async () => {
    if (e.props.isExpanded || !(await read($, active))) return next(e)
    if (!e.props.calls.some(c => callNeedsCard(c.tool, c.input, /issue\.json$/))) return next(e)
    return next({ ...e, props: { ...e.props, isExpanded: true } })
  })()))

  // Claude 본문 코드 블록·인용의 커밋 메시지·초안을 본문 아래 카드로 덧붙인다(본문은 엔진 그림 그대로)
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => await withCopy($, e, await (async () => {
    if (e.props.isSummary || !(await read($, active))) return next(e)
    const found = parseAnswerDrafts(e.props.text)
    if (found.length === 0) return next(e)
    const ui = $.ui.resolve(e)
    const { Box } = ui
    const width = Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const row = await next(e)
    return (
      <Box flexDirection="column">
        {row}
        {found.map((x, i) => (
          <AnswerDraftCard key={String(i)} ui={ui} d={x} width={width} />
        ))}
      </Box>
    )
  })()))

  // 하위 에이전트·teammate·다른 세션이 보낸 메시지는 접힌 한 줄 대신 본문을 펼친 카드로 그린다. 펼친 화면(ctrl+o)은 엔진 그대로 둔다
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => await withCopy($, e, await (async () => {
    if (e.props.isExpanded || !(await read($, active))) return next(e)
    if (!e.props.from && !e.props.text.includes('<cross-session-message')) return next(e)
    const m = parseIncoming(e.props.text, e.props.from?.name ?? '', e.props.origin.kind)
    if (m.lines.length === 0) return next(e)
    const ui = $.ui.resolve(e)
    const width = Math.max(40, (e.viewport?.columns ?? 100) - 4)
    const card = <IncomingCard ui={ui} icon={m.icon} from={m.from} text={m.lines.join('\n')} more={m.more} width={width} />
    // 메시지에 작업용 경로의 초안 파일이 나오면 읽어 바로 아래에 붙인다
    const found = await draftsFromText(e.props.text, p => $.fs.read(p), (await $.env.get('HOME')) ?? '')
    if (found.length === 0) return card
    const { Box } = ui
    return (
      <Box flexDirection="column">
        {card}
        {found.map(d => (
          <DraftCard key={d.path} ui={ui} d={d} width={width} />
        ))}
      </Box>
    )
  })()))
}
