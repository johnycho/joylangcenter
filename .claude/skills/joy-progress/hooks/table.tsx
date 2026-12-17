// 표 그리기: 칸 너비를 고정한 행을 쌓아 열을 맞추고, 쓸 수 있는 폭에 맞춰 간격·열 폭·숨길 열을 정한다.
import type { EngineInterface } from 'claude-code'

export type Ui = ReturnType<EngineInterface['ui']['resolve']>
export type Part = { text: string; color?: string; bold?: boolean; href?: string }
/** 표 한 칸: 글자 하나 또는 색이 다른 조각 여러 개 */
export type Cell = Part | { parts: Part[] }
/**
 * 표 열: `width` 는 넉넉할 때의 폭, `min` 은 줄일 수 있는 한계, `drop` 은 폭이 모자랄 때
 * 숨기는 순서(큰 수부터, 없으면 숨기지 않음).
 */
export type Col = { title: string; width: number; min?: number; drop?: number }

const GAP_MIN = 1
const GAP_MAX = 4

/** 쓸 수 있는 폭에 맞춰 보일 열·열 폭·간격을 정한다. 폭이 바뀔 때마다 다시 계산한다. */
export function layoutColumns(cols: Col[], avail: number): { shown: number[]; widths: number[]; gap: number } {
  let shown = cols.map((_, i) => i)
  const sep = (n: number, gap: number) => Math.max(0, n - 1) * (gap * 2 + 1)
  const minSum = (idx: number[]) => idx.reduce((a, i) => a + (cols[i]?.min ?? cols[i]?.width ?? 0), 0)
  while (shown.length > 2 && minSum(shown) + sep(shown.length, GAP_MIN) > avail) {
    const victim = shown.filter(i => cols[i]?.drop !== undefined).sort((a, b) => (cols[b]?.drop ?? 0) - (cols[a]?.drop ?? 0))[0]
    if (victim === undefined) break
    shown = shown.filter(i => i !== victim)
  }
  const ideal = shown.reduce((a, i) => a + (cols[i]?.width ?? 0), 0)
  const n = shown.length
  const spare = avail - ideal - sep(n, GAP_MIN)
  if (spare >= 0) {
    // 남는 폭은 간격을 먼저 넓히고, 나머지는 열 폭 비율대로 나눠 표가 화면 폭을 꽉 채우게 한다
    const gap = n > 1 ? Math.min(GAP_MAX, GAP_MIN + Math.floor(spare / (2 * (n - 1)))) : GAP_MIN
    const rest = avail - ideal - sep(n, gap)
    const widths = shown.map(i => (cols[i]?.width ?? 0) + Math.floor(((cols[i]?.width ?? 0) * rest) / Math.max(1, ideal)))
    const used = widths.reduce((a, w) => a + w, 0) + sep(n, gap)
    if (widths.length > 0) widths[widths.length - 1] = (widths[widths.length - 1] ?? 0) + Math.max(0, avail - used)
    return { shown, widths, gap }
  }
  const room = Math.max(0, avail - sep(n, GAP_MIN))
  const widths = shown.map(i => Math.max(cols[i]?.min ?? 4, Math.floor(((cols[i]?.width ?? 0) * room) / Math.max(1, ideal))))
  return { shown, widths, gap: GAP_MIN }
}

export const EMPTY: Part = { text: '—', color: 'inactive' }


/** 한 칸의 글자 조각들 */
const partsOf = (cell: Cell | undefined): Part[] => (!cell ? [] : 'parts' in cell ? cell.parts : [cell])

/**
 * 한 행에 든 그림 문자(이모지) 수.
 *
 * <p>터미널은 그림 문자를 두 칸으로 그리는데 칸 폭 계산은 한 칸으로 셀 때가 있어, 그 수만큼 행이 오른쪽으로 밀려
 * 테두리를 넘는다. 표 폭을 이 수만큼 줄여 넘치지 않게 한다.
 */
export function wideCount(row: Cell[]): number {
  return row.reduce((n, c) => n + partsOf(c).reduce((m, p) => m + (p.text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0), 0), 0)
}

export function Table({ ui, cols, rows, avail }: { ui: Ui; cols: Col[]; rows: Cell[][]; avail: number }) {
  const { Box, Text, Link } = ui
  const slack = rows.reduce((n, r) => Math.max(n, wideCount(r)), 0)
  const { shown, widths, gap } = layoutColumns(cols, Math.max(10, avail - slack))
  const cellOf = (cell: Cell | undefined, isHead: boolean) => {
    const parts: Part[] = cell ? partsOf(cell) : [{ text: '' }]
    return parts.map((p, i) => {
      const text = (
        <Text key={String(i)} wrap="truncate-end" color={isHead ? 'subtle' : p.color} bold={isHead || p.bold} underline={Boolean(p.href)}>
          {p.text}
        </Text>
      )
      return p.href ? (
        <Link key={String(i)} href={p.href}>
          {text}
        </Link>
      ) : (
        text
      )
    })
  }
  const line = (cells: Cell[], isHead: boolean, key: string) => (
    <Box key={key} flexDirection="row">
      {shown.map((ci, k) => {
        const c = cols[ci]
        return (
          <Box key={c?.title ?? String(ci)} flexDirection="row" flexShrink={0}>
            {k > 0 && (
              <Box paddingX={gap}>
                <Text color="inactive">│</Text>
              </Box>
            )}
            <Box flexDirection="row" width={widths[k]} flexShrink={0}>
              {cellOf(cells[ci], isHead)}
            </Box>
          </Box>
        )
      })}
    </Box>
  )
  return (
    <Box flexDirection="column" width={avail}>
      {line(cols.map(c => ({ text: c.title })), true, 'head')}
      <Text color="inactive">{'─'.repeat(Math.max(0, avail))}</Text>
      {rows.map((r, i) => line(r, false, String(i)))}
    </Box>
  )
}
