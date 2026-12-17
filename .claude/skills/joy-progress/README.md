# joy-progress

joylangcenter 세션 입력창 위에 joy-bot 자동화 상태를 보여 주는 Claude Code mod 입니다. Orca·상태 파일·git 은 읽기만 하고, joylangcenter 폴더에서 연 세션에서만 동작합니다.

## 설치

Claude Code 는 mod 를 사용자 범위 `~/.claude/skills/` 에서만 불러온다(프로젝트 `.claude/skills/` 의 mod 는 읽지 않음). PC 마다 한 번 링크를 건다. 새 세션부터 동작한다.

```bash
ln -sfn ~/Documents/joylangcenter/.claude/skills/joy-progress ~/.claude/skills/joy-progress
```

## 보여 주는 것

- **joy-bot 자동화 표** (경고가 있거나 자동화가 실행 중이거나 `/board --pin` 으로 고정했을 때만): `자동화 │ 마지막 실행 │ 결과 │ 다음 실행`. 결과는 이모지와 사유만 씁니다: `✅`(완료)·`⏭️ <precheck 출력>`(건너뜀)·`▶`(실행 중, 고정 글자)·`❌ <사유>`(실패). 표 아래 범례에 뜻이 있습니다. 화면은 선택 대기 줄이 있을 때만 다시 그립니다(joy-bot 자동화 세션도 이 폴더에서 돌아, 계속 다시 그리면 Orca 가 화면이 멈추길 기다리므로).
- **경고 줄**: `🚩` `state/<이름>-failed` 가 남아 있으면 다음 실행을 건너뛴다는 표시, 미커밋 변경이 있으면 새 글 반영 worker 가 시작 확인에서 실패한다는 표시, gh 활성 계정이 johnycho 가 아니면 `🔑` 전환 필요 표시(미커밋 변경은 `❗`). 조회 실패가 여럿이면 한 줄에 하나씩 보입니다. 경고가 있으면 테두리가 노랑.
- **선택 대기**: 선택지 질문·계획 승인 창이 떠 있는 동안 대기 줄과 운영체제 알림.
- **승인 요청(확인 창)**: `bash ~/.claude/skills/joy-progress/bin/request-approval.sh --title "<무엇을>" [--detail "<근거>"]` 를 실행하면 사용자 설정 훅(`bin/confirm-hook.py`)이 그 탭에 Claude Code 확인 창을 띄운다(일반 권한 확인과 같아 Orca 에서 입력 대기 중). 허용 = 승인(종료코드 0), 거부 = 거절. 훅이 확인 창을 띄울 때 남긴 표시를 스크립트가 확인하므로, 훅 없이 실행되면 승인으로 보지 않는다(종료코드 2). mod 화면(카드 등)은 쓰지 않는다 — mod 의 tool.check 는 기본 보안 플러그인이 먼저 처리해 확인 창을 띄울 수 없다. 훅 등록은 사용자가 PC 마다 한 번: `! bash ~/.claude/skills/joy-progress/bin/install-hook.sh`.
- **받은 메시지 펼침**: 하위 에이전트·teammate·다른 세션이 보낸 메시지는 접힌 한 줄(`Message from @… (ctrl+o to expand)`) 대신 테두리 카드(`🤖 <에이전트>`·`📨 <세션>`)로 본문을 마크다운 포맷팅해 보여 줍니다(60줄까지, 넘으면 `… n줄 더 (ctrl+o)`, 앞쪽 harness 안내 줄은 뺌). ctrl+o 로 펼친 화면은 그대로입니다.
- **하위 에이전트 결과 카드**: 리뷰 형식이 아닌 하위 에이전트 결과(포그라운드·백그라운드)를 그 실행 기록 아래 `🤖 하위 에이전트 결과` 카드로 보여 줍니다(성공 `✅`·실패 `❌`, 본문 앞 12줄 마크다운). `hooks/markdown.tsx`·`hooks/messages.tsx` 는 `table.tsx`·`board.ts` 처럼 세 mod 에 같은 사본을 둡니다.
- **초안 카드**: 작업용 경로(`/tmp`·scratchpad·`specs/`·`jira-sync/`)의 초안을 Write·Read 하거나, git commit 하거나, 받은 메시지에 그 경로가 나오면 그 실행 기록(메시지) 아래에 기본 펼침 카드로 보여 줍니다 — `📋 작업 지시서`(`specs/*.md`·`*-spec.md`·`[목표]`/`[대상]`/`[할 일]` 줄), `✍️ 커밋 메시지`(`git commit -F <파일>`·`-m`·heredoc, `commit-*.md` — 제목 줄 굵게), `🎫 Jira 본문/댓글 초안`(ADF JSON 을 마크다운으로 풂), `📄 Confluence 초안`(storage HTML 을 마크다운으로 풂), `💬 메시지 초안`(`slack-*.md`·`*-draft.md`·`draft*.md`), 그 밖 마크다운은 `📝 <파일명>`. 본문은 마크다운 포맷팅, 80줄까지. 같은 파일은 최신 것만 보이고, 레포 문서·규칙·소스·블로그 원고(`*.mdx`)는 카드로 그리지 않습니다. `hooks/drafts.tsx` 는 세 mod 에 같은 사본입니다.
- **보드 버튼**: 입력창 위 joy-bot 표 머리글 오른쪽에 `[새로고침]`(r)과, `/board --pin` 으로 고정했을 때만 `[고정 해제]`(x). 대화창에 출력한 `/board` 에는 새로고침만 있습니다.

## 명령

| 명령 | 동작 |
|---|---|
| `/board` | 선택지 창에서 절을 골라(여러 개) 지금 대화창에 출력 |
| `/board auto,warn` | 고른 절을 지금 대화창에 출력 |
| `/board … --pin` | 입력창 위에 고정 (계속 보이고 자동 갱신) |
| `/board --pin` | 선택지 창에서 절을 골라 고정 |
| `/board --off` | 고정 전체 해제 |
| `/board warn --off` | 고정된 것 중 해당 절만 빼기 |
| `/board --help` | 사용법 |

절 이름(쉼표·띄어쓰기로 여러 개, 한글 가능): `auto`(자동화) 마지막·다음 실행·결과, `warn`(경고) 실패 표시·미커밋 변경·gh 계정·조회 실패.

## 읽는 곳

| 정보 | 출처 | 주기 |
|---|---|---|
| 자동화 목록·마지막·다음 실행 | `orca automations list --json` (joy-bot `bot.json` id 로 거름) | 1분, git·gh auth·orca 명령 직후 |
| 마지막 실행 결과 | `orca automations runs --id <id> --limit 1 --json` | 1분 |
| 실패 표시 | `~/.orca/bots/joy-bot/state/*-failed` | 1분 |
| 미커밋 변경·gh 계정 | `git status --porcelain`, `gh auth status` | 1분 |
