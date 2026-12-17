// 상태 화면 머리글(제목·새로고침·고정 해제 버튼)과 접기 안내: 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
import type { Ui } from './table'

/** 글자 폭: 한글·한자·그림 문자는 두 칸. */
export function textWidth(s: string): number {
  let n = 0
  for (const ch of s) {
    if (/[️‍]/.test(ch)) continue
    n += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u.test(ch) ? 2 : 1
  }
  return n
}

export const REFRESH_LABEL = '↻'
export const CLOSE_LABEL = '✕'
export const BUSY_LABEL = '⏳'
/** 새로고침 중 번갈아 보이는 모래시계: 둘 다 두 칸이라 바뀌어도 버튼 폭이 같다 */
export const BUSY_FRAMES = [BUSY_LABEL, '⌛'] as const

/** 새로고침 중 버튼 글자: 프레임 네 번마다 모래시계를 뒤집는다 */
export function busyLabelOf(frame: number): string {
  return BUSY_FRAMES[Math.floor(frame / 4) % BUSY_FRAMES.length] ?? BUSY_LABEL
}

/** 새로고침 결과 안내 글(toast) */
export function refreshToast(error: unknown): string {
  return error === undefined ? '↻ 새로고침했습니다' : `⚠️ 새로고침 실패: ${String(error instanceof Error ? error.message : error).slice(0, 160)}`
}

/** 터미널 버튼은 `[ 이름 ]` 으로 그려 이름보다 네 칸 넓다. */
const buttonWidth = (label: string) => textWidth(label) + 4

/**
 * 머리글 오른쪽 버튼 영역 폭: `[ ↻ ] [ ✕ ]` 가 차지하는 폭으로 고정해 제목 줄이 흔들리지 않게 한다.
 * 새로고침 중 두 칸짜리 `⏳` 로 바뀌어도 들어가도록 둘 중 넓은 쪽으로 잡는다.
 */
export function buttonsWidth(hasClose: boolean): number {
  return Math.max(buttonWidth(REFRESH_LABEL), buttonWidth(BUSY_LABEL)) + (hasClose ? 1 + buttonWidth(CLOSE_LABEL) : 0)
}

/** 엔진이 입력창 위 영역에 그리는 접기 토글 `[-]` 안내. 좁으면 빈 문자열. */
export function collapseHint(inner: number): string {
  const hint = '[-] 를 누르면 이 영역을 접습니다'
  return inner >= 70 ? hint : ''
}

/**
 * 제목은 남는 폭에 맞춰 끝을 자르고, 버튼은 늘 첫 줄 오른쪽에 아이콘만으로 둔다.
 *
 * @param busy 새로고침이 도는 중이면 `[↻]` 를 모래시계로 바꿔 눌린 것을 보인다(버튼 폭은 그대로)
 * @param frame 모래시계를 뒤집는 데 쓰는 프레임 번호
 */
export function BoardHeader({ ui, title, onRefresh, onClose, busy = false, frame = 0 }: { ui: Ui; title: string; onRefresh: () => void; onClose?: () => void; busy?: boolean; frame?: number }) {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="row" justifyContent="space-between">
      <Box flexShrink={1}>
        <Text bold wrap="truncate-end">
          {title}
        </Text>
      </Box>
      <Box flexDirection="row" columnGap={1} flexShrink={0} width={buttonsWidth(Boolean(onClose))}>
        <Button key="refresh" label={busy ? busyLabelOf(frame) : REFRESH_LABEL} hotkey="r" onPress={onRefresh} />
        {onClose && <Button key="close" label={CLOSE_LABEL} hotkey="x" onPress={onClose} />}
      </Box>
    </Box>
  )
}
