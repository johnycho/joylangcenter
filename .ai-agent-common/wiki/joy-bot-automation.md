# Wiki · joy-bot 자동화 규칙

조이 센터의 정기 자동화는 Orca 봇 **joy-bot** 하나로 운영한다. 지금 있는 세 자동화(네이버 새 글 반영, JOY 언어치료 매거진, 주간 네이버 검색 리포트)가 기준이며, **새 자동화도 아래 방식 그대로** 만든다. 파일 원본은 [`tools/joy-bot/`](../../tools/joy-bot/README.md).

## 1) 실행 구조 — Home Chat이 워커를 띄운다
- Orca 자동화는 `--bot joy-bot --runs-in chat`(Home Chat)으로 만든다. 실행마다 새 대화(`--runs-in new`)로 만들지 않는다.
- 자동화 프롬프트는 워커 하나만 띄우고 턴을 끝낸다:
  `orca orchestration worker-start --environment local --spec-file /Users/hyeonjun.cho/.orca/bots/joy-bot/<name>-spec.md --worktree path:/Users/hyeonjun.cho/Documents/joylangcenter --agent claude --task-title "<자동화 이름>"`
- 워커가 `worker_done`을 보내면 Home Chat은 결과를 짧게 보고만 한다. 워커가 `worker_done` 없이 멈추거나 `worker-start`가 실패하면 재시도하지 않고 `state/<name>-failed`에 사유를 쓰고 보고한다.
- 결과적으로 Home Chat에는 결과 요약만, 작업 과정은 워커 대화에 남는다.

## 2) 파일 구성
| 파일 | 역할 |
|---|---|
| `tools/joy-bot/<name>-spec.md` | 워커 지침. 섹션: 시작 확인 → 작업 → 전송 → 실패 처리 → 금지 → worker_done 보고 |
| `tools/joy-bot/<name>-notify.py` | Slack 전송(Block Kit). `--dry-run` 필수, 전송 성공 후 `state/`에 기록 |
| `tools/joy-bot/<name>-fetch.*` | (필요 시) 데이터 수집 스크립트 |
| 자료 조사·작성 규칙이 긴 경우 | `.ai-agent-common/skills/<name>/SKILL.md`로 분리(예: `slp-trend`) |

- 위 파일은 레포가 원본이고, 봇 폴더(`~/.orca/bots/joy-bot/`)에는 심볼릭 링크로 건다.
- 새 자동화를 넣으면 `tools/joy-bot/SOUL.md`의 허용 범위, `tools/joy-bot/README.md`의 파일 표·복구 절차를 함께 고친다.
- **레포를 고치면 바로 커밋·푸시한다.** 미커밋 변경이 있으면 새 글 반영 워커가 시작 확인에서 실패한다.

## 3) 상태·비밀값
- 실행 기록은 `~/.orca/bots/joy-bot/state/`에 `<name>-` 접두어로 둔다(레포에 넣지 않음). 중복 방지·호수 매기기 같은 이력도 여기.
- 실패하면 `state/<name>-failed`를 남기고, 사람이 지우기 전까지 다음 실행은 건너뛴다(precheck에서 확인).
- 토큰·계정은 **macOS 키체인 `joy-bot-*` 서비스**에만 둔다(예: `joy-bot-slack`, `joy-bot-naver`). 레포·스펙·로그에 쓰지 않는다.

## 4) 스케줄·precheck
- 주간 리포트류는 **매주 월요일 09:00 (Asia/Seoul)**.
- `--precheck`로 할 일이 없거나 실패 기록이 있는 회차는 Claude 없이 건너뛴다(예: `test ! -f .../state/<name>-failed`).

## 5) Slack 메시지 형식 (Block Kit)
- 맨 위 `header`(이모지 + 제목), 바로 아래 `context`(기간, 출처 등. 구분은 ` | `).
- 수치·순위는 **`table` 블록**, 추이는 **막대그래프 이미지**(QuickChart, 날짜 라벨에 요일 표기 예: `12/01(월)`).
- 섹션 사이에는 `divider`.
- **가운데점(·) 금지.** 나열은 쉼표나 ` | `.
- 홈페이지 페이지를 가리킬 때는 주소·슬러그 대신 **글 제목 링크**. 봇이 쓰는 문장에서는 `{/blog/<slug>}`처럼 경로만 쓰고 notify 스크립트가 제목 링크로 바꾼다.
- 링크 미리보기는 의도한 경우만(`unfurl_links`).
- 새 형식은 실제 채널에 보내기 전에 `chat.scheduleMessage`로 먼 미래 예약 → 바로 `chat.deleteScheduledMessage`로 블록 검증한다(채널에 안 보임).

## 6) 내용의 정확성
- **합계·비율·차이는 모델이 암산하지 않고 스크립트로 계산**한다. 비율은 분모를 밝힌다.
- 외부 자료(논문 등)는 직접 열어 확인한 것만 인용한다.
- 같은 내용은 한 번만 보낸다(이력으로 중복 확인). 전송 실패 시 재시도하지 않는다.

## 7) 만들고 나서
- `orca automations run --id <id>`로 한 번 실행해 실제 채널 결과와 Home Chat 보고를 확인하고, 봇이 쓴 숫자는 데이터와 대조한다. 실제 채널에 보내는 테스트는 사용자 확인 후.
