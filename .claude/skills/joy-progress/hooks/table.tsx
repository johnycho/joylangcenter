// 표 그리기: 칸 너비를 고정한 행을 쌓아 열을 맞추고, 내용 폭과 쓸 수 있는 폭에 맞춰 간격·열 폭·숨길 열을 정한다.
import type { EngineInterface } from 'claude-code'

export type Ui = ReturnType<EngineInterface['ui']['resolve']>
export type Part = { text: string; color?: string; bold?: boolean; href?: string }
/**
 * 표 한 칸: 글자 하나, 색이 다른 조각 여러 개, 여러 줄(줄마다 조각들), 또는 요소 칸.
 * 요소 칸(`node`)은 버튼·누르는 링크처럼 글자 조각으로 나타낼 수 없는 것을 칸 폭 상자 안에 그린다. 열 폭은 `text`(그 요소가
 * 화면에서 차지하는 글, 예: 버튼이면 `[ 💾 ][ ✏️ ]`)로 잰다. 한 줄로 그려지는 요소만 넣는다.
 */
export type Cell = Part | { parts: Part[] } | { lines: Part[][] } | { node: unknown; text: string }
/**
 * 표 열: `width` 는 내용이 없을 때의 폭(내용이 있으면 내용 폭을 쓴다), `max` 는 내용이 길어도 넘지 않을 폭,
 * `min` 은 줄일 수 있는 한계, `drop` 은 폭이 모자랄 때 숨기는 순서(큰 수부터, 없으면 숨기지 않음).
 * `align` 이 `center` 면 머리글과 칸 글을 열 폭 가운데에 둔다(없으면 왼쪽).
 * `grow` 면 폭이 남을 때 남는 폭을 이 열이 받아 표가 주어진 폭(테두리 안쪽)을 채운다(없으면 남는 폭은 비워 둔다).
 */
export type Col = { title: string; width: number; min?: number; max?: number; drop?: number; align?: 'center'; grow?: true }

const GAP_MIN = 1
/** 열에 max 를 따로 주지 않으면 내용 폭만큼 넓힌다(화면이 모자랄 때만 layoutColumns 가 줄인다) */
const MAX_DEFAULT = Number.POSITIVE_INFINITY

/** 글자 폭: 한글·한자·그림 문자는 두 칸. */
export function cellWidth(s: string): number {
  let n = 0
  for (const ch of s) {
    if (/[\uFE0F\u200D]/.test(ch)) continue
    n += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]|\p{Extended_Pictographic}/u.test(ch) ? 2 : 1
  }
  return n
}

/**
 * 열 폭을 내용에 맞춘다: 머리 글과 칸들의 가장 긴 줄 폭을 그 열의 폭으로 쓰고, `max` 를 넘지 않게 한다.
 * 열 사이는 세로줄 양옆 간격이 띄우므로 열 폭에 여유 칸을 더하지 않는다(좁은 화면에서 내용이 잘리지 않게).
 * 내용이 `min` 보다 짧으면 `min` 도 내용 폭으로 낮춰 짧은 열이 넓어지지 않게 한다.
 */
export function measureColumns(cols: Col[], rows: Cell[][]): Col[] {
  if (rows.length === 0) return cols
  return cols.map((c, i) => {
    const longest = Math.max(cellWidth(c.title), ...rows.flatMap(r => linesOf(r[i]).map(l => cellWidth(l.map(p => p.text).join('')))))
    const width = Math.min(c.max ?? MAX_DEFAULT, longest)
    return { ...c, width, min: Math.min(c.min ?? width, width) }
  })
}

/**
 * 쓸 수 있는 폭에 맞춰 보일 열·열 폭·간격을 정한다. 폭이 바뀔 때마다 다시 계산한다.
 *
 * <p>넉넉하면 열마다 내용 폭, 세로줄 양옆 한 칸으로 두고 남는 폭은 쓰지 않는다. 모자라면 가장 넓은 열부터
 * `min` 까지 줄이고, 그래도 모자라면 `drop` 순서로 열을 숨긴다.
 */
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
  // 넉넉하면 열은 내용 폭, 간격은 최소로 둔다(남는 폭은 표 오른쪽에 비워 칸 안에 여백이 생기지 않게). grow 열이 있으면 그 열이 남는 폭을 받는다
  if (ideal + sep(n, GAP_MIN) <= avail) {
    const widths = shown.map(i => cols[i]?.width ?? 0)
    const grow = shown.findIndex(i => cols[i]?.grow)
    if (grow >= 0) widths[grow] = (widths[grow] ?? 0) + (avail - ideal - sep(n, GAP_MIN))
    return { shown, widths, gap: GAP_MIN }
  }
  const room = Math.max(0, avail - sep(n, GAP_MIN))
  const widths = shown.map(i => cols[i]?.width ?? 0)
  const mins = shown.map(i => Math.min(cols[i]?.min ?? 4, cols[i]?.width ?? 0))
  let over = widths.reduce((a, w) => a + w, 0) - room
  while (over > 0) {
    // 줄일 여유가 있는 열 가운데 가장 넓은 열을 한 칸씩 줄인다
    let k = -1
    widths.forEach((w, j) => {
      if (w > (mins[j] ?? 0) && (k < 0 || w > (widths[k] ?? 0))) k = j
    })
    if (k < 0) break
    widths[k] = (widths[k] ?? 0) - 1
    over--
  }
  return { shown, widths, gap: GAP_MIN }
}

/** 표를 내용 폭으로 그릴 때의 폭: 열마다 내용 폭, 열 사이는 세로줄 양옆 한 칸씩, 그림 문자 보정 포함. */
export function naturalWidth(cols: Col[], rows: Cell[][]): number {
  if (rows.length === 0) return 0
  const widths = measureColumns(cols, rows).map(c => c.width)
  const slack = rows.reduce((n, r) => Math.max(n, wideCount(r)), 0)
  return widths.reduce((a, w) => a + w, 0) + Math.max(0, widths.length - 1) * (GAP_MIN * 2 + 1) + slack
}

/**
 * 표를 담는 테두리 상자 폭(테두리·안쪽 여백 4칸 포함): 화면이 넓으면 내용 폭에서 멈추고, 좁으면 화면 폭에 맞춘다.
 * `lines` 는 상자 안에 표와 함께 보이는 한 줄 글들의 폭으로, 상자가 그보다 좁아지지 않게 한다.
 */
export function fitBoxWidth(screen: number, tables: { cols: Col[]; rows: Cell[][] }[], lines: number[] = []): number {
  const content = Math.max(0, ...lines, ...tables.map(t => naturalWidth(t.cols, t.rows)))
  return Math.min(screen, Math.max(40, content + 4))
}

export const EMPTY: Part = { text: '—', color: 'inactive' }


/** 한 칸의 줄들(줄마다 글자 조각들) */
export const linesOf = (cell: Cell | undefined): Part[][] =>
  !cell ? [[]] : 'node' in cell ? [[{ text: cell.text }]] : 'lines' in cell ? (cell.lines.length > 0 ? cell.lines : [[]]) : 'parts' in cell ? [cell.parts] : [[cell]]

/** 줄 여러 개를 한 칸으로. 한 줄이면 조각들 칸으로 둔다. */
export const multiLine = (lines: Part[][]): Cell => (lines.length === 1 ? { parts: lines[0] ?? [] } : { lines })

/**
 * 한 행에 든 그림 문자(이모지) 수.
 *
 * <p>터미널은 그림 문자를 두 칸으로 그리는데 칸 폭 계산은 한 칸으로 셀 때가 있어, 그 수만큼 행이 오른쪽으로 밀려
 * 테두리를 넘는다. 표 폭을 이 수만큼 줄여 넘치지 않게 한다.
 */
export function wideCount(row: Cell[]): number {
  const count = (parts: Part[]) => parts.reduce((m, p) => m + (p.text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0), 0)
  // 여러 줄 칸이 있으면 화면 줄마다 세어 가장 많은 줄을 쓴다
  const height = row.reduce((most, c) => Math.max(most, linesOf(c).length), 1)
  let most = 0
  for (let k = 0; k < height; k++) most = Math.max(most, row.reduce((n, c) => n + count(linesOf(c)[k] ?? []), 0))
  return most
}

/** 글자 모양(색·굵기·링크)이 같은 이웃 조각을 하나로 합친다(그릴 노드 수를 줄인다). */
export function mergeParts(parts: Part[]): Part[] {
  const out: Part[] = []
  for (const p of parts) {
    const last = out[out.length - 1]
    if (last && !last.href && !p.href && last.color === p.color && Boolean(last.bold) === Boolean(p.bold)) out[out.length - 1] = { ...last, text: last.text + p.text }
    else out.push(p)
  }
  return out
}

/** 가로줄. joint(┼·┴)를 주면 세로줄 자리에 넣어 열과 이어지게 그린다. 표 폭(avail)을 넘지 않는다 */
export function ruleText(widths: number[], gap: number, avail: number, joint?: string): string {
  const text = joint ? widths.map(w => '─'.repeat(w)).join(`${'─'.repeat(gap)}${joint}${'─'.repeat(gap)}`) : '─'.repeat(widths.reduce((a, w) => a + w, 0) + Math.max(0, widths.length - 1) * (gap * 2 + 1))
  return text.slice(0, Math.max(0, avail))
}

/**
 * 행 구분: 행마다 그 행 위에 가로줄을 그을지. 주지 않으면 행마다 긋는다(행이 한 줄이어도). 묶음으로 나눌 때만 지정한다
 */
export function groupRules(rows: Cell[][], ruleBefore?: boolean[]): boolean[] {
  if (ruleBefore) return rows.map((_, i) => i > 0 && Boolean(ruleBefore[i]))
  return rows.map((_, i) => i > 0)
}

/**
 * 머리글 아래와 표 끝에 가로줄을 긋고(세로줄 자리는 ┼·┴ 로 이음), 행 사이에도 긋는다.
 *
 * @param ruleBefore 행 번호마다 그 행 위에 가로줄을 그을지(묶음 구분). 주지 않으면 행마다 긋는다
 */
export function Table({ ui, cols, rows, avail, ruleBefore }: { ui: Ui; cols: Col[]; rows: Cell[][]; avail: number; ruleBefore?: boolean[] }) {
  const { Box, Text, Link } = ui
  const slack = rows.reduce((n, r) => Math.max(n, wideCount(r)), 0)
  const { shown, widths, gap } = layoutColumns(measureColumns(cols, rows), Math.max(10, avail - slack))
  // 입력창 위 영역은 노드 수·깊이·크기 한도가 있어, 칸은 너비를 정한 Box 하나와 그 안의 글자만으로 그린다
  const justifyOf = (ci: number) => (cols[ci]?.align === 'center' ? 'center' : undefined)
  const partsLine = (parts: Part[], isHead: boolean) =>
    mergeParts(parts.length > 0 ? parts : [{ text: '' }]).map((p, i) => {
      const text = (
        <Text key={String(i)} wrap="truncate-end" color={isHead ? 'subtle' : p.color} bold={isHead || p.bold || undefined} underline={p.href ? true : undefined}>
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
  const pad = ' '.repeat(gap)
  // 행 높이는 그 행에서 줄이 가장 많은 칸에 맞추고, 다른 칸은 첫 줄에 둔다. 세로줄도 그 높이만큼 긋는다
  const line = (cells: Cell[], isHead: boolean, key: string) => {
    const height = shown.reduce((most, ci) => Math.max(most, linesOf(cells[ci]).length), 1)
    const sep = Array.from({ length: height }, () => `${pad}│${pad}`).join('\n')
    return (
      <Box key={key} flexDirection="row">
        {shown.flatMap((ci, k) => {
          const lines = linesOf(cells[ci])
          const source = cells[ci]
          const cell =
            source && 'node' in source ? (
              <Box key={`c${String(ci)}`} flexDirection="row" width={widths[k]} flexShrink={0} justifyContent={justifyOf(ci)}>
                {source.node as never}
              </Box>
            ) : lines.length === 1 ? (
              <Box key={`c${String(ci)}`} flexDirection="row" width={widths[k]} flexShrink={0} justifyContent={justifyOf(ci)}>
                {partsLine(lines[0] ?? [], isHead)}
              </Box>
            ) : (
              <Box key={`c${String(ci)}`} flexDirection="column" width={widths[k]} flexShrink={0}>
                {lines.map((parts, row) => (
                  <Box key={String(row)} flexDirection="row" justifyContent={justifyOf(ci)}>
                    {partsLine(parts, isHead)}
                  </Box>
                ))}
              </Box>
            )
          return k === 0
            ? [cell]
            : [
                <Text key={`s${String(ci)}`} color="inactive">
                  {sep}
                </Text>,
                cell,
              ]
        })}
      </Box>
    )
  }
  const shownWidths = widths.slice(0, shown.length)
  const rule = ruleText(shownWidths, gap, avail, '┼')
  const before = groupRules(rows, ruleBefore)
  return (
    <Box flexDirection="column" width={avail}>
      {line(cols.map(c => ({ text: c.title })), true, 'head')}
      <Text color="inactive">{rule}</Text>
      {rows.flatMap((r, i) =>
        before[i]
          ? [
              <Text key={`r${String(i)}`} color="inactive">
                {rule}
              </Text>,
              line(r, false, String(i)),
            ]
          : [line(r, false, String(i))],
      )}
      {rows.length > 0 && <Text color="inactive">{ruleText(shownWidths, gap, avail, '┴')}</Text>}
    </Box>
  )
}
