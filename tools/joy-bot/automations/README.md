# joy-bot 자동화 정의

Orca에 등록된 joy-bot 자동화 세 개의 백업입니다(2026-12-16 기준). 자동화를 바꾸면 이 폴더도 같이 고쳐 커밋합니다.
프롬프트 원문은 같은 폴더의 `*.prompt.txt`에 있습니다. Claude agent quota 도달 시, inbound-rules의 Codex fallback 자동화가 다음 검사 주기에 worker를 Codex로 실행합니다.

| 이름 | 주기 (Asia/Seoul) | precheck | 프롬프트 |
|---|---|---|---|
| 네이버 새 글 반영 (10분) | `*/10 * * * *` | `/Users/hyeonjun.cho/.orca/bots/joy-bot/precheck.sh` | `naver-sync.prompt.txt` |
| 주간 네이버 검색 리포트 (매주 월 9시) | `FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0` | `test ! -f /Users/hyeonjun.cho/.orca/bots/joy-bot/state/seo-failed` | `seo-report.prompt.txt` |
| JOY 언어치료 매거진 (매주 월 9시) | `FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0` | `true` | `trend-magazine.prompt.txt` |

세 자동화의 공통 설정은 다음과 같습니다.

- 봇: `joy-bot`, 에이전트 `claude`
- 실행 위치: Home 대화(`--runs-in chat`)
- 결과: 대화로(`--results-to chat`)
- 놓친 실행: 720분 안이면 한 번 실행(`--missed-run-grace-minutes 720`)

## Codex quota fallback

세 Claude 자동화 각각에 `(Codex quota fallback)` 자동화를 둡니다. 원본의 Orca 실행 이력에서 quota/limit에 의한 `dispatch_failed`가 확인된 경우에만 동작합니다. 10분 주기 자동화는 다음 10분 경계 1분 뒤 확인하고, 주간 자동화는 월요일 09:01부터 23:01까지 매시간 확인합니다. fallback worker의 Codex 실행이 성공하거나 진행 중이면 중복으로 시작하지 않습니다. Codex 시작도 실패하면 10분(일반 자동화), 1시간(주간 자동화) 뒤 다시 확인합니다.

fallback prompt는 원본 내용을 복사하고 `worker-start --agent claude`만 `worker-start --agent codex`로 바꿉니다. fallback automations의 원본 설정은 `~/IdeaProjects/inbound-rules/tools/automation-fallback/automations.json`과 설치 스크립트에 있습니다.

## 재등록 (복구)

`~/.orca/bots/joy-bot/` 의 링크와 키체인을 먼저 준비하세요(상위 `README.md`의 복구 1~4단계). 준비가 끝나면 이 폴더에서 아래 명령을 실행합니다.

```bash
cd ~/Documents/joylangcenter/tools/joy-bot/automations

orca automations create --bot joy-bot --runs-in chat --results-to chat \
  --name '네이버 새 글 반영 (10분)' --trigger '*/10 * * * *' --timezone Asia/Seoul \
  --precheck "$HOME/.orca/bots/joy-bot/precheck.sh" --missed-run-grace-minutes 720 \
  --prompt "$(cat naver-sync.prompt.txt)"

orca automations create --bot joy-bot --runs-in chat --results-to chat \
  --name '주간 네이버 검색 리포트 (매주 월 9시)' --trigger 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0' --timezone Asia/Seoul \
  --precheck "test ! -f $HOME/.orca/bots/joy-bot/state/seo-failed" --missed-run-grace-minutes 720 \
  --prompt "$(cat seo-report.prompt.txt)"

orca automations create --bot joy-bot --runs-in chat --results-to chat \
  --name 'JOY 언어치료 매거진 (매주 월 9시)' --trigger 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0' --timezone Asia/Seoul \
  --precheck true --missed-run-grace-minutes 720 \
  --prompt "$(cat trend-magazine.prompt.txt)"
```

프롬프트 안의 경로는 `/Users/hyeonjun.cho/...` 로 고정돼 있습니다. 사용자 이름이 다른 맥에서는 `*.prompt.txt`의 경로를 먼저 바꾸세요.

## 프롬프트에 없는 처리

- 봇은 worker_done을 받으면 결과를 보고하기 전에 `orca orchestration worker-release --dispatch <id>`로 워커 터미널을 닫습니다. 이 처리는 봇 메모리에 있는 규칙입니다.
- Home 대화에 `/clear`를 자동화로 보내지 않습니다. 보내면 이후 실행이 모두 막힙니다.
