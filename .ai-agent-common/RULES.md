# 조이 언어발달센터 홈페이지 — 에이전트 규칙

> 이 파일이 규칙 색인의 원본이다. 루트 `CLAUDE.md`·`AGENTS.md` 는 이 파일로 가는 링크이고, 에이전트는 루트에서 읽으므로 아래 경로는 모두 레포 루트 기준이다.

조이 언어발달센터 홈페이지 (Docusaurus). 커뮤니티 글은 `blog/*.mdx`로 작성하며, 파일 하나만 추가하면 커뮤니티 게시판 · 블로그 · 홈 미리보기에 자동 반영된다.

## 규칙은 `.ai-agent-common/` 에서 관리한다
작업 규칙은 **wiki(참조) · skill(절차) · hook(자동 검증)** 으로 분리되어 [`.ai-agent-common/`](.ai-agent-common/README.md) 에 중앙 관리된다. Claude Code·Codex 가 같은 원본을 쓰고, `.claude/`·`.codex/`·`.agents/` 에는 그 에이전트 전용인 것(등록 파일, 훅 입출력 변환 어댑터)과 이 폴더로 가는 링크만 둔다. 색인: [`.ai-agent-common/README.md`](.ai-agent-common/README.md)

- **게시글(.mdx) 작성 규칙** → [`.ai-agent-common/wiki/blog-authoring.md`](.ai-agent-common/wiki/blog-authoring.md)
  - 절차/스킬 → [`.ai-agent-common/skills/blog-post/SKILL.md`](.ai-agent-common/skills/blog-post/SKILL.md) (또는 `/blog-post`)
  - 핵심: 네이버 블로그 크롤 → 이미지는 **`static/img/blog/` 파일로 저장(base64 금지, 성능)** → 마크다운 정리 → 표준 푸터
- **Git 계정 정책** → [`.ai-agent-common/wiki/git-account.md`](.ai-agent-common/wiki/git-account.md)
  - 이 저장소는 **johnycho** 계정으로 커밋·푸시 (머신 기본은 johny-cho). 커밋/푸시 시 hook이 자동 검증.
- **Vercel 배포 정책** → [`.ai-agent-common/wiki/vercel-deploy.md`](.ai-agent-common/wiki/vercel-deploy.md)
  - `vercel`/`vercel --prod` 등 배포는 **실행 전 사용자에게 물어보고 승인 후** 진행 (대상: `tools/joyutils`).
- **joy-bot(Orca) 자동화 규칙** → [`.ai-agent-common/wiki/joy-bot-automation.md`](.ai-agent-common/wiki/joy-bot-automation.md)
  - 정기 자동화는 joy-bot 하나로, Home Chat이 워커를 띄우는 방식·Block Kit 메시지 형식·키체인 비밀값 등 기존 자동화와 같은 방식으로 만든다.

## 에이전트별 차이 (Claude Code · Codex)
이 파일과 wiki·skill 본문은 Claude Code 표기로 쓴다. Codex 세션에서는 아래 표대로 바꿔 읽는다. 규칙·절차·자동 검증 대상은 같다.

| 항목 | Claude Code | Codex |
|---|---|---|
| 지침 | `CLAUDE.md` | `AGENTS.md` (둘 다 `.ai-agent-common/RULES.md` 링크) |
| skill 호출 | `/blog-post` (`.claude/skills/<이름>` — `.ai-agent-common/skills/<이름>` 링크) | `$blog-post` (`.agents/skills` — 같은 폴더로 가는 링크). 본문의 `/<이름>` 은 `$<이름>` 으로 읽는다 |
| 사용자 확인·선택 | `AskUserQuestion` 선택지 창 | 번호 선택지를 텍스트로 제시하고 번호로 답받는다 (`1. <안> (추천)` `2. <안>` …) |
| 승인 요청 카드(사용자가 화면에서 누름) | `bash ~/.claude/skills/joy-progress/bin/request-approval.sh --title "<무엇을>" [--detail "<내용>"] --wait` → joylangcenter 범위 Claude 세션 입력창 위 🙋 카드 [승인]·[거절] + 운영체제 알림 → 누르면 요청한 세션에 결과 메시지가 온다 `--wait` 를 붙여 턴을 끝내지 않고 결정을 기다린다(그동안 Orca 상태 작업 중, 셸 제한 시간 600000ms): 승인 종료코드 0·거절 1, 9분 안에 결정이 없으면 3 → `--wait-id <요청ID>` 로 이어서 기다린다. 기다리는 동안 Orca 작업 공간은 안 읽음 + 메모 "🙋 승인 대기" 승인은 이 레포 작업을 하는 세션이 직접 요청한다. 다른 레포 세션이 대신 `--wait` 로 요청하면 이 레포 세션 하나가 함께 기다린다(그 탭도 Orca 작업 중) 범위 안 세션이 요청할 때는 `--wait` 대신 `--title …` 로 등록하고 출력된 요청 ID 로 `--confirm <ID>` 를 실행해 자기 탭에 Claude Code 확인 창을 띄운다(Orca 확인 대기, 허용 = 승인·거부 = 거절, mod 가 기록·전달). 등록만 하고 턴을 끝내도 mod 가 그 세션에 `--confirm` 을 지시한다. 카드가 뜨면 항상 범위 안 탭 하나에 확인 창이 뜬다. 확인 창은 사용자 설정 훅(mod `bin/confirm-hook.py`)이 띄우고, 훅이 확인 창을 띄운 경우에만 mod 가 결과를 기록한다(훅이 없으면 승인되지 않음). 훅 등록은 사용자가 PC 마다 한 번 직접 실행한다: `! bash ~/.claude/skills/<mod>/bin/install-hook.sh`(Claude 가 자기 확인 창 설정을 바꾸지 않도록). 범위 밖 세션은 `--wait` 로 기다리고 범위 안 세션 하나가 `--confirm` 확인 창을 띄운다(mod 가 그 세션에 지시). | 없음 — 번호 선택지 |
| 명령 실행 확인 창 | 훅의 `ask` | `.codex/rules/*.rules` 의 `prompt` 규칙. 규칙이 알아보지 못하는 형태(묶은 명령 등)는 훅이 막고 단독 명령으로 다시 실행하라고 안내한다 |
| hook 등록 | `.claude/settings.json` → `.claude/hooks/run-check.sh <검사>` → `.ai-agent-common/hooks/<검사>.sh` | `.codex/hooks.json` → `.codex/hooks/run-check.sh` 가 `.claude/settings.json` 에 등록된 검사(같은 `.ai-agent-common/hooks/<검사>.sh`)를 같은 순서로 실행한다. 처음 한 번 `/hooks` 에서 신뢰해야 동작한다 |

- hook 을 추가·변경할 때는 `.ai-agent-common/hooks/` 의 검사 스크립트(에이전트 무관 약속은 [README](README.md) 의 "검사 스크립트 약속")와 `.claude/settings.json` 등록만 고친다(Codex 쪽은 어댑터가 같은 등록을 따라간다). 고친 뒤 `python3 .codex/hooks/run-check.test.py` 로 두 에이전트의 결과가 같은지 확인한다(어댑터를 고쳤으면 `--before HEAD` 를 붙여 전후도 비교). `.codex/hooks.json` 을 바꿨으면 `python3 .codex/hooks/trust-check.py` 로 Codex 훅 신뢰를 확인한다(`modified` 면 Codex 에서 `/hooks` 로 다시 신뢰).
- skill·wiki 를 추가할 때는 `.ai-agent-common/skills/<이름>/`·`.ai-agent-common/wiki/` 에만 만들고, Claude 용으로 `.claude/skills/<이름>` 링크(`../../.ai-agent-common/skills/<이름>`)를 하나 건다(Codex `.agents/skills` 는 폴더째 링크라 따로 할 일이 없다). `.claude/skills/` 의 실제 폴더는 Claude 전용 mod(`joy-progress`)다.
- 하위 에이전트·worker 는 지금 세션의 에이전트를 따른다(Codex 세션이면 codex, Claude 세션이면 claude). joy-bot 정기 자동화는 wiki 에 적힌 에이전트 그대로 둔다.

## 참고
- 로컬에서 네이버 지도는 도메인 인증 제한으로 "API 인증 실패"가 뜬다(운영 사이트에선 정상).
- 게시판/공유 컴포넌트: `src/components/BlogCards.tsx`. 커뮤니티/게시글 페이지 스타일: `src/theme/Blog*`, `src/css/custom.css`.
