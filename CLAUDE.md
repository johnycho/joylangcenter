# CLAUDE.md

조이 언어발달센터 홈페이지 (Docusaurus). 커뮤니티 글은 `blog/*.mdx`로 작성하며, 파일 하나만 추가하면 커뮤니티 게시판 · 블로그 · 홈 미리보기에 자동 반영된다.

## 규칙은 `.claude/` 에서 관리한다
작업 규칙은 **wiki(참조) · skill(절차) · hook(자동 검증)** 으로 분리되어 [`.claude/`](.claude/README.md) 에 중앙 관리된다. 색인: [`.claude/README.md`](.claude/README.md)

- **게시글(.mdx) 작성 규칙** → [`.claude/wiki/blog-authoring.md`](.claude/wiki/blog-authoring.md)
  - 절차/스킬 → [`.claude/skills/blog-post/SKILL.md`](.claude/skills/blog-post/SKILL.md) (또는 `/blog-post`)
  - 핵심: 네이버 블로그 크롤 → 이미지는 **`static/img/blog/` 파일로 저장(base64 금지, 성능)** → 마크다운 정리 → 표준 푸터
- **Git 계정 정책** → [`.claude/wiki/git-account.md`](.claude/wiki/git-account.md)
  - 이 저장소는 **johnycho** 계정으로 커밋·푸시 (머신 기본은 johny-cho). 커밋/푸시 시 hook이 자동 검증.
- **Vercel 배포 정책** → [`.claude/wiki/vercel-deploy.md`](.claude/wiki/vercel-deploy.md)
  - `vercel`/`vercel --prod` 등 배포는 **실행 전 사용자에게 물어보고 승인 후** 진행 (대상: `tools/joyutils`).
- **joy-bot(Orca) 자동화 규칙** → [`.claude/wiki/joy-bot-automation.md`](.claude/wiki/joy-bot-automation.md)
  - 정기 자동화는 joy-bot 하나로, Home Chat이 워커를 띄우는 방식·Block Kit 메시지 형식·키체인 비밀값 등 기존 자동화와 같은 방식으로 만든다.

## 에이전트별 차이 (Claude Code · Codex)
이 파일(`AGENTS.md`는 이 파일로 가는 링크)과 wiki·skill 본문은 Claude Code 표기로 쓴다. Codex 세션에서는 아래 표대로 바꿔 읽는다. 규칙·절차·자동 검증 대상은 같다.

| 항목 | Claude Code | Codex |
|---|---|---|
| skill 호출 | `/blog-post` (`.claude/skills/`) | `$blog-post` (`.agents/skills/` — `.claude/skills/` 로 가는 링크). 본문의 `/<이름>` 은 `$<이름>` 으로 읽는다 |
| 사용자 확인·선택 | `AskUserQuestion` 선택지 창 | 번호 선택지를 텍스트로 제시하고 번호로 답받는다 (`1. <안> (추천)` `2. <안>` …) |
| 명령 실행 확인 창 | 훅의 `ask` | `.codex/rules/*.rules` 의 `prompt` 규칙. 규칙이 알아보지 못하는 형태(묶은 명령 등)는 훅이 막고 단독 명령으로 다시 실행하라고 안내한다 |
| hook 등록 | `.claude/settings.json` → `.claude/hooks/*.sh` | `.codex/hooks.json` → `.codex/hooks/claude-bridge.sh` 가 `.claude/settings.json` 에 등록된 훅을 그대로 실행한다. 처음 한 번 `/hooks` 에서 신뢰해야 동작한다 |

- hook 을 추가·변경할 때는 `.claude/settings.json` 과 `.claude/hooks/` 만 고친다(Codex 쪽은 브리지가 따라간다). 고친 뒤 `python3 .codex/hooks/claude-bridge.test.py` 로 두 에이전트의 결과가 같은지 확인한다.
- 하위 에이전트·worker 는 지금 세션의 에이전트를 따른다(Codex 세션이면 codex, Claude 세션이면 claude). joy-bot 정기 자동화는 wiki 에 적힌 에이전트 그대로 둔다.

## 참고
- 로컬에서 네이버 지도는 도메인 인증 제한으로 "API 인증 실패"가 뜬다(운영 사이트에선 정상).
- 게시판/공유 컴포넌트: `src/components/BlogCards.tsx`. 커뮤니티/게시글 페이지 스타일: `src/theme/Blog*`, `src/css/custom.css`.
