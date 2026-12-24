import { expect, test } from 'claude-code/testing'

import { fitColumnWidths, parseMarkdown, structureText, wrapToWidth } from '../hooks/markdown'
import { cellWidth } from '../hooks/table'

// 한 줄로 길게 이어 쓴 질문·완료 보고를 꼬리표·번호 목록·문장 줄로 나눈다
test('질문: 번호 선택지를 목록으로, 추천 표시, 물음 문장은 굵게', async () => {
  const q =
    '이 레포 테스트는 전부 JUnit 4 이고 build.gradle 에 useJUnitPlatform() 이 없어 JUnit 5 테스트는 실행되지 않습니다. 1) (Recommended) test 블록에 useJUnitPlatform() 을 넣고 vintage 엔진으로 함께 돌린다 2) 기존 레포 관례대로 JUnit 4 로 작성한다(한국어 메서드명). 어느 쪽으로 할까요? 참고: 구조는 명시 호출로 진행 중입니다.'
  expect(structureText(q)).toBe(
    [
      '이 레포 테스트는 전부 JUnit 4 이고 build.gradle 에 useJUnitPlatform() 이 없어 JUnit 5 테스트는 실행되지 않습니다.',
      '',
      '1. **(추천)** test 블록에 useJUnitPlatform() 을 넣고 vintage 엔진으로 함께 돌린다',
      '2. 기존 레포 관례대로 JUnit 4 로 작성한다(한국어 메서드명).',
      '',
      '**어느 쪽으로 할까요?**',
      '',
      '**참고**',
      '구조는 명시 호출로 진행 중입니다.',
    ].join('\n'),
  )
})

test('완료 보고: 꼬리표마다 굵은 머리, 문장은 목록, (1)(2) 는 번호 목록', async () => {
  const r =
    '한 일: 화면 3개에 분기를 넣었습니다. 공용 헬퍼와 spec 3개를 추가했습니다. 확인 결과: yarn test 통과, 확인 사항은 (1) 서버 키가 꺼져 있으면 404, (2) 품목도 끝까지 순회, (3) 전체일 때는 palletId 를 보내지 않음. 남은 것: 커밋·리뷰와 stg 실기기 확인이 필요합니다.'
  expect(structureText(r)).toBe(
    [
      '**한 일**',
      '- 화면 3개에 분기를 넣었습니다.',
      '- 공용 헬퍼와 spec 3개를 추가했습니다.',
      '',
      '**확인 결과**',
      '- yarn test 통과, 확인 사항은',
      '',
      '  1. 서버 키가 꺼져 있으면 404',
      '  2. 품목도 끝까지 순회',
      '  3. 전체일 때는 palletId 를 보내지 않음.',
      '',
      '**남은 것**',
      '커밋·리뷰와 stg 실기기 확인이 필요합니다.',
    ].join('\n'),
  )
})

test('여러 문장 항목은 첫 문장 아래 목록으로, 항목 사이 한 줄', async () => {
  const t = '키만으로는 조회와 쓰기를 가를 수 없어서 범위를 좁힐 방안을 두 가지로 정리했습니다. (1) 첫 안이다. 파일 하나만 고치고 컨트롤러는 그대로 둔다. (2) 둘째 안이다. 컨트롤러 파일 15개를 고쳐야 한다. 어느 안으로 할까?'
  expect(structureText(t)).toBe(['키만으로는 조회와 쓰기를 가를 수 없어서 범위를 좁힐 방안을 두 가지로 정리했습니다.', '', '1. 첫 안이다.', '  - 파일 하나만 고치고 컨트롤러는 그대로 둔다.', '', '2. 둘째 안이다.', '  - 컨트롤러 파일 15개를 고쳐야 한다.', '', '**어느 안으로 할까?**'].join('\n'))
})

test('짧은 줄·목록·코드·표는 그대로', async () => {
  const t = ['짧은 줄: 그대로', '- 목록: ' + 'x'.repeat(130), '```', 'a: ' + 'y'.repeat(130), '```', '| a | b |'].join('\n')
  expect(structureText(t)).toBe(t)
})

test('표 칸은 자르지 않고 칸 폭 안에서 줄을 바꾼다', async () => {
  expect(fitColumnWidths([5, 10], 40)).toEqual([5, 10])
  expect(fitColumnWidths([6, 80, 80], 60)).toEqual([6, 27, 27])
  const text = '화면마다 기존 방식을 유지합니다. 목록은 @Inject restClient, 상세는 @Prop restClient 를 씁니다.'
  const lines = wrapToWidth(text, 20)
  expect(lines.every(l => cellWidth(l) <= 20)).toBe(true)
  expect(lines.join(' ').replace(/\s+/g, ' ')).toBe(text)
  expect(wrapToWidth('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
})

test('꼬리표 없는 여러 문장은 목록으로, 괄호 밖 쉼표로 길게 이어진 나열은 항목마다', async () => {
  const t = 'Critical(비JSON 오류 본문은 남기지 않고 길이·형식만 기록, JSON 이면 그대로), Recommended(설정 주석과 Javadoc 문구 정리), 본문 상한 32KB→12KB, 마스킹 플래그 연동을 반영했습니다(변경: A·B, C). 테스트는 283 중 281 통과했고 커밋은 하지 않았습니다.'
  expect(structureText(t)).toBe(
    [
      '- Critical(비JSON 오류 본문은 남기지 않고 길이·형식만 기록, JSON 이면 그대로)',
      '- Recommended(설정 주석과 Javadoc 문구 정리)',
      '- 본문 상한 32KB→12KB',
      '- 마스킹 플래그 연동을 반영했습니다(변경: A·B, C).',
      '- 테스트는 283 중 281 통과했고 커밋은 하지 않았습니다.',
    ].join('\n'),
  )
})

test('[라벨] 절: 첫 절 말고는 앞에 빈 줄, 라벨은 굵게, 링크와 한 글자 체크 표시는 절로 보지 않는다', async () => {
  const blocks = parseMarkdown('[목표] 무엇을 한다\n[대상] 어디\n[할 일]\n1. 첫째\n2. 둘째\n[범위] 이 파일만')
  expect(blocks.map(b => b.kind)).toEqual(['para', 'blank', 'para', 'blank', 'para', 'list', 'list', 'blank', 'para'])
  expect(blocks[0]).toEqual({ kind: 'para', text: '**[목표]** 무엇을 한다' })
  expect(blocks[4]).toEqual({ kind: 'para', text: '**[할 일]**' })
  // 이미 빈 줄이 있으면 하나만
  expect(parseMarkdown('[목표] a\n\n[대상] b').map(b => b.kind)).toEqual(['para', 'blank', 'para'])
  // 문단 중간 뒤에 오는 절도 띄운다
  expect(parseMarkdown('앞 문장\n[보고] 결과').map(b => b.kind)).toEqual(['para', 'blank', 'para'])
  // 마크다운 링크·한 글자 대괄호는 그대로
  expect(parseMarkdown('[문서](https://example.com) 참고')[0]).toEqual({ kind: 'para', text: '[문서](https://example.com) 참고' })
  expect(parseMarkdown('[x] 완료')[0]).toEqual({ kind: 'para', text: '[x] 완료' })
})
