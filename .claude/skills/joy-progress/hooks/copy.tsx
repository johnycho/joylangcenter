// 카드 복사 버튼: 그린 트리에서 테두리가 있는 상자(카드)마다 제목 줄 오른쪽에 [⧉ 복사] 를 붙이고, 누르면 카드 글 전체를 복사한다.
// 여러 mod 가 같은 사본을 둔다. 특정 mod 에 대한 내용을 넣지 않는다.

export const COPY_LABEL = ' ⧉ 복사 '
/** 누른 뒤 잠깐 보이는 글자. 셋 다 여덟 칸이라 바뀌어도 버튼 폭이 같다 */
export const COPIED_LABEL = '✓ 복사됨'
export const COPY_FAILED_LABEL = ' ✗ 실패 '
/** 누른 뒤 글자를 바꿔 두는 시간 */
export const COPIED_MS = 1500

/** 방금 누른 카드와 그 결과 */
export type CopiedState = { key: string; ok: boolean } | null

type Node = { type?: unknown; props?: Record<string, unknown>; children?: unknown } | string | number | boolean | null | undefined | readonly Node[]
type Element = { type: unknown; props?: Record<string, unknown>; children?: Node[] }

const isElement = (n: unknown): n is Element => typeof n === 'object' && n !== null && !Array.isArray(n) && 'type' in n

/** 요소의 자식: 그린 요소는 element.children, 함수 부품의 입력은 props.children */
function childrenOf(n: Element): Node[] {
  const c = (n.children ?? n.props?.children) as Node
  if (c === undefined || c === null || c === false) return []
  return Array.isArray(c) ? (c as Node[]).flat(Infinity as 1) : [c]
}

/** 가로줄만 있는 줄(카드 구분선·표 가로줄)은 글에서 뺀다 */
const isRuleLine = (s: string) => /^[\s─┄┼┴━═]+$/.test(s) && /[─┄┼┴━═]/.test(s)

/**
 * 그린 트리의 글. 세로로 쌓는 상자는 줄을 나누고, 가로로 놓는 상자는 한 줄로 잇는다. 버튼·가로줄은 뺀다.
 */
export function elementText(node: Node): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(elementText).join('')
  if (!isElement(node)) return ''
  if (typeof node.type === 'function') return elementText((node.type as (p: unknown) => Node)({ ...(node.props ?? {}), children: node.children ?? node.props?.children }))
  if (node.type === 'Button') return ''
  const parts = childrenOf(node).map(elementText)
  if (node.type === 'Text' || node.type === 'Link') return parts.join('')
  if (node.type !== 'Box') return parts.join('')
  const row = node.props?.flexDirection === 'row'
  if (row) return parts.filter(p => p.trim()).join(' ')
  return parts
    .flatMap(p => p.split('\n'))
    .filter(l => !isRuleLine(l))
    .join('\n')
}

/** 카드 글: 줄 끝 공백을 지우고 빈 줄이 셋 이상 이어지지 않게 한다 */
export function cardText(card: Node): string {
  return elementText(card)
    .split('\n')
    .map(l => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 카드 글로 정하는 버튼 key. 같은 글이면 다시 그려도 같은 key */
export function keyOf(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return `copy:${(h >>> 0).toString(16)}`
}

/** 카드 첫 줄에 이미 복사 버튼(key 가 copy: 로 시작)이 있는지 */
function hasCopyButton(card: Element): boolean {
  const first = childrenOf(card)[0]
  if (!isElement(first)) return false
  const scan = (n: Node, depth: number): boolean => {
    if (!isElement(n) || depth > 3) return false
    if (n.type === 'Button' && String(n.props?.key ?? '').startsWith('copy:')) return true
    return childrenOf(n).some(c => scan(c, depth + 1))
  }
  return scan(first, 0)
}

type CopyUi = { Box: unknown; Button: unknown }
type RenderNode = ReturnType<typeof h>

/**
 * 트리 안의 카드(테두리가 있는 상자)마다 첫 줄 오른쪽에 복사 버튼을 붙인다. 카드 안의 카드에는 다시 붙이지 않는다.
 *
 * @param onCopy 버튼을 누르면 카드 글과 누른 화면을 받는다
 * @param copied 방금 누른 카드(그 카드 버튼만 결과 글자로 보인다)
 */
export function withCopyButtons<T>(ui: CopyUi, tree: T, onCopy: (text: string, surface?: string) => void, copied: CopiedState = null): T {
  const { Box, Button } = ui as { Box: (props: never) => RenderNode; Button: (props: never) => RenderNode }
  const visit = (n: Node): Node => {
    if (Array.isArray(n)) return n.map(visit)
    if (!isElement(n)) return n
    // 함수 부품(카드 등)은 펼쳐서 본다
    if (typeof n.type === 'function') return visit((n.type as (p: unknown) => Node)({ ...(n.props ?? {}), children: n.children ?? n.props?.children }))
    if (n.type === 'Box' && n.props?.borderStyle) {
      // 같은 카드를 여러 mod 가 감싸도 버튼은 하나만(이미 붙은 카드는 그대로)
      if (hasCopyButton(n)) return n
      const text = cardText(n)
      const kids = childrenOf(n)
      if (!text || kids.length === 0) return n
      const key = keyOf(text)
      const label = copied?.key === key ? (copied.ok ? COPIED_LABEL : COPY_FAILED_LABEL) : COPY_LABEL
      const button = h(Button, { key, label, onPress: (press?: { surface?: string }) => onCopy(text, press?.surface) })
      const head = h(Box, { flexDirection: 'row', justifyContent: 'space-between' }, h(Box, { flexShrink: 1, flexGrow: 1 }, kids[0]), h(Box, { flexShrink: 0 }, button))
      return { ...n, children: [head, ...kids.slice(1)] as Node[] }
    }
    const kids = childrenOf(n)
    if (kids.length === 0) return n
    return { ...n, children: kids.map(visit) as Node[] }
  }
  return visit(tree as Node) as T
}
