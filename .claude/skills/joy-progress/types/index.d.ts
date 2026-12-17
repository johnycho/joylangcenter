/** 승인 요청 카드 한 건(bin/request-approval.sh --title … 이 남김) */
export type ApprovalRequest = {
  id: string
  sessionId: string
  /** 요청한 세션의 범위: inbound · johny-dev · joylangcenter · other */
  scope: string
  title: string
  detail: string
  cwd: string
  /** 요청 시각(초) */
  at: number
  /** 기다리는 동안 안 읽음·메모로 표시한 Orca 작업 공간 경로와 원래 메모 */
  orcaPath?: string
  prevComment?: string
  /** 요청한 Claude 가 --wait 로 턴을 끝내지 않고 결정을 기다리는지(그러면 결과 메시지를 따로 보내지 않는다) */
  wait?: boolean
}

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

declare module 'claude-code' {
  interface PluginState {
    'joy-progress': {
      /** 승인 요청 카드(같은 범위) */
      requests: Shaped<ApprovalRequest[]>
      /** [승인]·[거절] 결과 안내 */
      reqMsg: string
      joy: Shaped<JoyState | null>
      /** 사용자 선택·승인을 기다리는 동안의 안내 글, 없으면 빈 문자열 */
      waiting: string
      tick: number
    }
  }
}
