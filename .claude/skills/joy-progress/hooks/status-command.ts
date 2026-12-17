// 상태 명령(`/<이름> [--pin|--off|--help]`): 상태를 대화창에 출력하거나 입력창 위에 고정한다.
// 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다 — 명령 이름·제목은 쓰는 쪽이 넘긴다.

export type StatusCommand =
  | { op: 'print' }
  | { op: 'pin' }
  | { op: 'off' }
  | { op: 'help' }
  /** 읽지 못한 단어 */
  | { op: 'unknown'; word: string }

/** 명령 뒤에 붙인 말을 읽는다: 없음(출력)·`--pin`·`--off`·`--help`/`-h` */
export function parseStatusCommand(args: string): StatusCommand {
  const words = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { op: 'print' }
  if (words.length > 1) return { op: 'unknown', word: words.slice(1).join(' ') }
  const w = words[0] ?? ''
  if (w === '--pin') return { op: 'pin' }
  if (w === '--off') return { op: 'off' }
  if (w === '--help' || w === '-h') return { op: 'help' }
  return { op: 'unknown', word: w }
}

/** 출력한 명령 결과의 첫 줄. 출력 카드 훅이 이 줄로 자기 출력인지 알아본다. */
export const PRINT_HEAD = '📋 화면 출력: '

/** 명령 결과 글이 상태 출력인지(앞에 Claude Code 가 붙이는 `mod-a+mod-b: ` 같은 플러그인 이름은 떼고 본다) */
export function isPrintedOutput(text: string): boolean {
  const first = (text.split('\n')[0] ?? '').replace(/^[\w+-]+:\s*/, '')
  return first.startsWith(PRINT_HEAD)
}

export function statusUsage(name: string, what: string): string {
  return [
    '| 명령 | 동작 |',
    '|---|---|',
    `| \`/${name}\` | 대화창에 출력: ${what} |`,
    `| \`/${name} --pin\` | 입력창 위에 고정 (계속 보이고 자동 갱신) |`,
    `| \`/${name} --off\` | 고정 해제 |`,
    `| \`/${name} --help\` | 이 사용법 |`,
  ].join('\n')
}

export type StatusHooks = {
  setPinned: (on: boolean) => Promise<void>
  /** 데이터를 새로 읽는다 */
  refresh: () => Promise<void>
  /** 기록용 요약(마크다운). 화면에는 출력 카드·입력창 위 훅이 그린다 */
  summary: () => Promise<string>
}

/**
 * 상태 명령 하나를 처리한다.
 *
 * @param name 명령 이름(`/` 없이)
 * @param what 보여 주는 것의 이름(출력 첫 줄·안내에 쓴다)
 */
export async function runStatus(name: string, what: string, args: string, hooks: StatusHooks): Promise<{ text: string }> {
  const cmd = parseStatusCommand(args)
  switch (cmd.op) {
    case 'help':
      return { text: `**/${name} 사용법**\n\n${statusUsage(name, what)}` }
    case 'unknown':
      return { text: `알 수 없는 입력입니다: \`${cmd.word}\` (받은 입력: \`${args.trim()}\`). 사용법:\n\n${statusUsage(name, what)}` }
    case 'off':
      await hooks.setPinned(false)
      return { text: '입력창 위 고정을 해제했습니다.' }
    case 'pin':
      await hooks.refresh()
      await hooks.setPinned(true)
      // 고정은 입력창 위에 그리므로 명령 결과에는 한 줄 안내만 남긴다
      return { text: `📌 입력창 위에 고정했습니다: ${what} · 해제 /${name} --off` }
    case 'print':
      await hooks.refresh()
      return { text: `${PRINT_HEAD}${what}\n\n${await hooks.summary()}` }
  }
}
