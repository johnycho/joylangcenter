/** joy-bot 자동화 한 개의 마지막 실행 */
export type AutomationRow = {
  name: string
  enabled: boolean
  lastRunAt: number | null
  nextRunAt: number | null
  /** 마지막 실행 상태(Orca 값 그대로: completed·skipped_precheck·failed·running 등) */
  status: string
  /** 건너뛴 이유(precheck 출력)나 실패 사유 */
  note: string
}

export type JoyState = {
  automations: AutomationRow[]
  /** state/<이름>-failed 파일 이름들 */
  failed: string[]
  /** 미커밋 변경 파일 수 */
  dirty: number
  ghAccount: string
  readAt: number
  error: string
}

/** 리뷰 형식이 아닌 하위 에이전트 결과. */
export type AgentResult = {
  toolUseId: string
  type: string
  description: string
  headings: string[]
  lines: string[]
  outcome: 'ok' | 'fail' | ''
  /** 마크다운 본문 앞부분 */
  body?: string
  at: number
}

/** 초안 카드 한 건(공용 hooks/drafts.tsx 의 DraftDoc 과 같은 모양). */
export type DraftDoc = {
  toolUseId: string
  reportId?: string
  kind: 'spec' | 'commit' | 'jira' | 'confluence' | 'message' | 'markdown'
  icon: string
  label: string
  path: string
  file: string
  title: string
  body: string
  missing?: boolean
  at: number
}

/** agent.spawn 으로 본 하위 에이전트. */
export type SpawnedAgent = { agentId: string; toolUseId: string; type: string; description?: string }

declare module 'claude-code' {
  interface PluginState {
    'joy-progress': {
      joy: Shaped<JoyState | null>
      /** 사용자 선택·승인을 기다리는 동안의 안내 글, 없으면 빈 문자열 */
      waiting: string
      tick: number
      /** 이 세션이 표를 보일 세션인지 */
      active: boolean
      /** /board --pin 으로 고정한 절(쉼표로 이음), 없으면 빈 문자열 */
      pin: string
      /** [↻ 새로고침] 을 누른 뒤 다시 읽는 중 */
      refreshBusy: boolean
      /** 마지막으로 새로고침을 마친 시각(ms) */
      refreshedAt: number
      /** 리뷰 형식이 아닌 하위 에이전트 결과, 최근 20건 */
      agentResults: Shaped<AgentResult[]>
      /** 하위 에이전트 id → 그 Agent 호출의 tool_use_id */
      spawned: SpawnedAgent[]
      /** 초안 카드, 최근 20건(같은 파일은 최신 것만) */
      docs: Shaped<DraftDoc[]>
    }
  }
}
