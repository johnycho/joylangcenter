// /board 명령: 절 이름을 쉼표로 골라 대화창에 출력하거나(--pin 이면) 입력창 위에 고정한다.
// 특정 mod 에 대한 내용을 넣지 않는다 — 절 목록·이름은 쓰는 쪽이 BoardSpec 으로 넘긴다.
import type { EngineInterface } from 'claude-code'

/** 보여 주는 방식: --pin 이면 입력창 위에 고정, 아니면 지금 대화창에 출력 */
export type BoardDisplay = 'pin' | 'print'

export type BoardCommand<S extends string> =
  | { op: 'show'; sections: S[]; display: BoardDisplay }
  /** 절을 적지 않으면 선택지를 띄워 고르게 한다 */
  | { op: 'choose'; display: BoardDisplay }
  /** --off: 고정에서 뺄 절, 비어 있으면 전체 해제 */
  | { op: 'hide'; sections: S[] }
  | { op: 'help' }
  /** 읽지 못한 단어 */
  | { op: 'unknown'; word: string }

/** mod 마다 다른 절 정의 */
export type BoardSpec<S extends string> = {
  /** 화면에 나오는 순서 */
  order: readonly S[]
  /** 입력으로 받는 이름(영문·한글 별칭) → 절 */
  aliases: Record<string, S>
  /** 화면 출력 첫 줄·안내에 쓰는 이름 */
  names: Record<S, string>
  /** 선택지 창의 보기 */
  choices: Record<S, string>
  /** 사용법 맨 아래 절 설명 */
  legend: string
}

/** `/board` 뒤에 붙인 말을 읽는다. 절 이름은 쉼표(전각 쉼표·、 포함)·띄어쓰기로 여러 개, 옵션은 --pin·--off·--help.
 * 화면에 나오는 이름(`리뷰 지적`처럼 띄어 쓴 것)도 붙여 읽는다. */
export function parseBoard<S extends string>(spec: BoardSpec<S>, args: string): BoardCommand<S> {
  let text = args.trim().toLowerCase()
  for (const x of spec.order) {
    const name = spec.names[x].toLowerCase()
    if (name.includes(' ')) text = text.split(name).join(` ${x} `)
  }
  const words = text.split(/[,，、;\s]+/).filter(Boolean)
  if (words.includes('--help') || words.includes('-h')) return { op: 'help' }
  const isOff = words.includes('--off')
  const display: BoardDisplay = words.includes('--pin') ? 'pin' : 'print'
  const rest = words.filter(w => !['--off', '--pin'].includes(w))
  const picked = new Set<S>()
  for (const word of rest) {
    const section = spec.aliases[word] ?? spec.order.find(x => x === word)
    if (!section) return { op: 'unknown', word }
    picked.add(section)
  }
  const sections = spec.order.filter(x => picked.has(x))
  if (isOff) return { op: 'hide', sections }
  if (sections.length === 0) return { op: 'choose', display }
  return { op: 'show', sections, display }
}

/** 화면 출력한 명령 결과의 첫 줄. CommandOutput 훅이 이 줄로 어떤 절을 그릴지 읽는다. */
export const PRINT_HEAD = '📋 화면 출력: '

export function printedSections<S extends string>(spec: BoardSpec<S>, text: string): S[] {
  // 명령 결과 글 앞에 Claude Code 가 붙이는 플러그인 이름은 떼고 본다. 같은 명령을 여러 mod 가 등록하면
  // "mod-a+mod-b: " 처럼 이름이 + 로 이어진다
  const first = (text.split('\n')[0] ?? '').replace(/^[\w+-]+:\s*/, '')
  if (!first.startsWith(PRINT_HEAD)) return []
  const names = first.slice(PRINT_HEAD.length).split(' · ')
  return spec.order.filter(x => names.includes(spec.names[x]))
}

/** 고정 상태(쉼표로 이은 절 이름)를 절 목록으로 읽는다. */
export function sectionsOf<S extends string>(spec: BoardSpec<S>, pin: string): S[] {
  return spec.order.filter(x => pin.split(',').includes(x))
}

/** 선택지 창의 답을 절 목록으로 바꾼다. "기타"에 적은 글은 절 이름으로 읽어 본다. */
export function sectionsOfAnswer<S extends string>(spec: BoardSpec<S>, answer: string): S[] {
  const picked = spec.order.filter(x => answer.includes(spec.choices[x]))
  if (picked.length > 0) return picked
  const typed = parseBoard(spec, answer)
  return typed.op === 'show' ? typed.sections : []
}

export function boardUsage<S extends string>(spec: BoardSpec<S>): string {
  const all = spec.order.join(',')
  const last = spec.order[spec.order.length - 1] ?? ''
  return [
    '| 명령 | 동작 |',
    '|---|---|',
    '| `/board` | 선택지 창에서 절을 골라(여러 개) 지금 대화창에 출력 |',
    `| \`/board ${all}\` | 고른 절을 지금 대화창에 출력 |`,
    '| `/board … --pin` | 입력창 위에 고정 (계속 보이고 자동 갱신) |',
    '| `/board --pin` | 선택지 창에서 절을 골라 고정 |',
    '| `/board --off` | 고정 전체 해제 |',
    `| \`/board ${last} --off\` | 고정된 것 중 해당 절만 빼기 |`,
    '| `/board --help` | 이 사용법 |',
    '',
    `절 이름(쉼표·띄어쓰기로 여러 개, 한글 가능): ${spec.legend}`,
  ].join('\n')
}

/** 고정 상태를 읽고 쓰는 방법과, 고른 절을 출력·고정할 때의 요약 글 */
export type BoardHooks<S extends string> = {
  getPin: () => Promise<string>
  setPin: (pin: string) => Promise<void>
  /** 데이터를 새로 읽는다 */
  refresh: () => Promise<void>
  /** 기록용 요약(마크다운). 화면에는 CommandOutput·AbovePrompt 훅이 표를 그린다. */
  summary: (sections: S[]) => Promise<string>
}

/** `/board` 명령 하나를 처리한다. */
export async function runBoard<S extends string>($: EngineInterface, spec: BoardSpec<S>, args: string, hooks: BoardHooks<S>): Promise<{ text: string }> {
  const show = async (sections: S[], display: BoardDisplay) => {
    await hooks.refresh()
    const names = sections.map(x => spec.names[x]).join(' · ')
    if (display === 'print') return { text: `${PRINT_HEAD}${names}\n\n${await hooks.summary(sections)}` }
    await hooks.setPin(sections.join(','))
    // 고정은 입력창 위에 그리므로 명령 결과에는 한 줄 안내만 남긴다(요약 표를 붙이면 결과 자리에 글로 길게 찍힌다)
    return { text: `📌 입력창 위에 고정했습니다: ${names} · 해제 /board --off` }
  }
  const cmd = parseBoard(spec, args)
  switch (cmd.op) {
    case 'help':
      return { text: `**/board 사용법**\n\n${boardUsage(spec)}` }
    case 'unknown':
      return { text: `알 수 없는 입력입니다: \`${cmd.word}\` (받은 입력: \`${args.trim()}\`). 사용법:\n\n${boardUsage(spec)}` }
    case 'hide': {
      const left = cmd.sections.length === 0 ? [] : sectionsOf(spec, await hooks.getPin()).filter(x => !cmd.sections.includes(x))
      await hooks.setPin(left.join(','))
      return {
        text: left.length === 0
          ? '입력창 위 고정을 해제했습니다.'
          : `고정에서 뺐습니다: ${cmd.sections.map(x => spec.names[x]).join(' · ')} · 남은 고정: ${left.map(x => spec.names[x]).join(' · ')}`,
      }
    }
    case 'choose': {
      // 절이 하나뿐이면 고를 것이 없으니 선택지 창 없이 바로 그 절로
      if (spec.order.length === 1) return show([...spec.order], cmd.display)
      let answer = ''
      try {
        answer = await $.ui.ask(cmd.display === 'pin' ? '입력창 위에 무엇을 고정할까요?' : '무엇을 보여 줄까요?', {
          header: '보드',
          multiSelect: true,
          options: spec.order.map(x => spec.choices[x]),
        })
      } catch {
        return { text: `선택을 취소했습니다. /board ${spec.order.join(',')} [--pin] 처럼 바로 지정할 수도 있습니다.` }
      }
      const sections = sectionsOfAnswer(spec, answer)
      if (sections.length === 0) return { text: `알 수 없는 선택입니다: ${answer}` }
      return show(sections, cmd.display)
    }
    case 'show':
      return show(cmd.sections, cmd.display)
  }
}
