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
      joy: Shaped<JoyState | null>
      /** 사용자 선택·승인을 기다리는 동안의 안내 글, 없으면 빈 문자열 */
      waiting: string
      tick: number
      /** 이 세션이 표를 보일 세션인지 */
      active: boolean
      /** /board --pin 으로 고정한 절(쉼표로 이음), 없으면 빈 문자열 */
      pin: string
    }
  }
}
