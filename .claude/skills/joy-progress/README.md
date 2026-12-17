# joy-progress

joylangcenter 세션 입력창 위에 joy-bot 자동화 상태를 보여 주는 Claude Code mod 입니다. Orca·상태 파일·git 은 읽기만 하고, joylangcenter 폴더에서 연 세션에서만 동작합니다.

## 설치

Claude Code 는 mod 를 사용자 범위 `~/.claude/skills/` 에서만 불러온다(프로젝트 `.claude/skills/` 의 mod 는 읽지 않음). PC 마다 한 번 링크를 건다. 새 세션부터 동작한다.

```bash
ln -sfn ~/Documents/joylangcenter/.claude/skills/joy-progress ~/.claude/skills/joy-progress
```

## 보여 주는 것

- **확인 대기(Claude Code 확인 창)**: `request-approval.sh --confirm <요청ID>`를 실행하면 사용자 설정 훅(`bin/confirm-hook.py`)이 확인 창을 띄운다 — 그 탭이 Orca 에서 입력 대기 중으로 보인다. mod 는 tool.check 로 확인 창을 띄울 수 없다(기본 보안 플러그인이 먼저 처리). 훅이 확인 창을 띄운 경우에만 mod 가 결과를 기록한다. 훅 등록은 사용자가 PC 마다 한 번: `! bash ~/.claude/skills/joy-progress/bin/install-hook.sh`. 허용 = 승인, 거부 = 거절이고 기록·전달은 mod 가 한다(스크립트는 기록하지 않아 mod 가 없으면 승인되지 않음). 범위 밖 세션이 `--wait` 로 요청하면 범위 안 세션 하나에 이 명령을 지시한다.

- **🙋 승인 요청 카드**: Claude 세션이 `bash ~/.claude/skills/joy-progress/bin/request-approval.sh --title "<무엇을>" [--detail "<내용>"]` 로 요청하면 joylangcenter 범위의 모든 세션 입력창 위에 [승인]·[거절] 카드가 뜨고 운영체제 알림이 한 번 간다. 누르면 결과는 요청한 세션에 간다. 한 세션에서 누르면 다른 세션의 카드도 사라진다. `--wait` 를 붙이면 요청한 Claude 가 턴을 끝내지 않고 결정을 기다려 Orca 상태가 "작업 중"으로 유지된다(승인 0·거절 1·9분 경과 3 → `--wait-id <요청ID>`). 기다리는 동안 Orca 작업 공간은 안 읽음 + 메모 "🙋 승인 대기". 이 mod 범위 밖 세션이 `--wait` 로 요청하면 범위 안 세션 하나(먼저 선점)가 함께 기다려 그 탭도 Orca 작업 중으로 보인다.

- **joy-bot 자동화 표** (항상): `자동화 │ 마지막 실행 │ 결과 │ 다음 실행`. 결과는 `✅ 완료`·`💤 건너뜀 · <precheck 출력>`·`⠹ 실행 중`·`❌ 실패 · <사유>`.
- **경고 줄**: `state/<이름>-failed` 가 남아 있으면 다음 실행을 건너뛴다는 표시, 미커밋 변경이 있으면 새 글 반영 worker 가 시작 확인에서 실패한다는 표시, gh 활성 계정이 johnycho 가 아니면 전환 필요 표시. 경고가 있으면 테두리가 노랑.
- **승인·선택 대기**: 선택지 질문·계획 승인·명령 확인 창이 떠 있는 동안 대기 줄과 운영체제 알림.

## 읽는 곳

| 정보 | 출처 | 주기 |
|---|---|---|
| 자동화 목록·마지막·다음 실행 | `orca automations list --json` (joy-bot `bot.json` id 로 거름) | 1분, git·orca 명령 직후 |
| 마지막 실행 결과 | `orca automations runs --id <id> --limit 1 --json` | 1분 |
| 실패 표시 | `~/.orca/bots/joy-bot/state/*-failed` | 1분 |
| 미커밋 변경·gh 계정 | `git status --porcelain`, `gh auth status` | 1분 |
