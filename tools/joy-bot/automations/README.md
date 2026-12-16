# joy-bot 자동화 정의

Orca에 등록된 joy-bot 자동화 세 개의 백업입니다(2026-12-16 기준). 자동화를 바꾸면 이 폴더도 같이 고쳐 커밋합니다.
프롬프트 원문은 같은 폴더의 `*.prompt.txt`에 있습니다.

| 이름 | 주기 (Asia/Seoul) | precheck | 프롬프트 |
|---|---|---|---|
| 네이버 새 글 반영 (10분) | `*/10 * * * *` | `/Users/hyeonjun.cho/.orca/bots/joy-bot/precheck.sh` | `naver-sync.prompt.txt` |
| 주간 네이버 검색 리포트 (매주 월 9시) | `FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0` | `test ! -f /Users/hyeonjun.cho/.orca/bots/joy-bot/state/seo-failed` | `seo-report.prompt.txt` |
| JOY 언어치료 매거진 (매주 월 9시) | `FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0` | `test ! -f /Users/hyeonjun.cho/.orca/bots/joy-bot/state/trend-failed` | `trend-magazine.prompt.txt` |

세 자동화의 공통 설정은 다음과 같습니다.

- 봇: `joy-bot`, 에이전트 `claude`
- 실행 위치: Home 대화(`--runs-in chat`)
- 결과: 대화로(`--results-to chat`)
- 놓친 실행: 720분 안이면 한 번 실행(`--missed-run-grace-minutes 720`)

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
  --precheck "test ! -f $HOME/.orca/bots/joy-bot/state/trend-failed" --missed-run-grace-minutes 720 \
  --prompt "$(cat trend-magazine.prompt.txt)"
```

프롬프트 안의 경로는 `/Users/hyeonjun.cho/...` 로 고정돼 있습니다. 사용자 이름이 다른 맥에서는 `*.prompt.txt`의 경로를 먼저 바꾸세요.

## 프롬프트에 없는 처리

- 봇은 worker_done을 받으면 결과를 보고하기 전에 `orca orchestration worker-release --dispatch <id>`로 워커 터미널을 닫습니다. 이 처리는 봇 메모리에 있는 규칙입니다.
- Home 대화에 `/clear`를 자동화로 보내지 않습니다. 보내면 이후 실행이 모두 막힙니다.
