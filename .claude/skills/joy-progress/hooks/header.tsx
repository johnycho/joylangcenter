// 보드 머리글(제목·새로고침·고정 해제 버튼)과 접기 안내: 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.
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

export const REFRESH_LABEL = '↻ 새로고침'
export const CLOSE_LABEL = '✕ 고정 해제'

/** 터미널 버튼은 `[ 이름 ]` 으로 그려 이름보다 네 칸 넓다. */
const buttonWidth = (label: string) => textWidth(label) + 4

/**
 * 머리글 배치: 제목과 버튼이 한 줄에 들어가면 inline, 아니면 버튼을 제목 아래 줄로(below),
 * 그래도 좁으면 버튼 이름을 아이콘만(short).
 *
 * @param inner 테두리·안쪽 여백을 뺀 폭
 */
export function headerLayout(title: string, right: string, inner: number, hasClose: boolean): 'inline' | 'below' | 'short' {
  const buttons = buttonWidth(REFRESH_LABEL) + (hasClose ? 1 + buttonWidth(CLOSE_LABEL) : 0) + (right ? 1 + textWidth(right) : 0)
  if (textWidth(title) + 2 + buttons <= inner) return 'inline'
  return buttons <= inner ? 'below' : 'short'
}

/** 엔진이 입력창 위 영역에 그리는 접기 토글 `[-]` 안내. 좁으면 빈 문자열. */
export function collapseHint(inner: number): string {
  const hint = '[-] 를 누르면 이 영역을 접습니다'
  return inner >= 70 ? hint : ''
}

export function BoardHeader({ ui, title, right = '', inner, onRefresh, onClose }: { ui: Ui; title: string; right?: string; inner: number; onRefresh: () => void; onClose?: () => void }) {
  const { Box, Text, Button } = ui
  const layout = headerLayout(title, right, inner, Boolean(onClose))
  const isShort = layout === 'short'
  const buttons = (
    <Box flexDirection="row" columnGap={1} flexShrink={0}>
      {right && <Text color="subtle">{right}</Text>}
      <Button key="refresh" label={isShort ? '↻' : REFRESH_LABEL} hotkey="r" onPress={onRefresh} />
      {onClose && <Button key="close" label={isShort ? '✕' : CLOSE_LABEL} hotkey="x" onPress={onClose} />}
    </Box>
  )
  const heading = (
    <Text bold wrap="truncate-end">
      {title}
    </Text>
  )
  if (layout === 'inline')
    return (
      <Box flexDirection="row" justifyContent="space-between">
        <Box flexShrink={1}>{heading}</Box>
        {buttons}
      </Box>
    )
  return (
    <Box flexDirection="column">
      {heading}
      {buttons}
    </Box>
  )
}
