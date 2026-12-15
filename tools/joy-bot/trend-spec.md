# JOY 언어치료 매거진 — 주간 자동 실행

무인 실행이다. 사람에게 묻지 말고 아래대로 끝까지 진행한 뒤 `worker_done`으로 보고한다.
상태 폴더: `/Users/hyeonjun.cho/.orca/bots/joy-bot/state` (이하 STATE)

## 1. 시작 확인

- `STATE/trend-failed`가 있으면 아무것도 하지 말고 "지난 실패 미확인"이라고만 보고한다.

## 2. 매거진 만들기

- `/Users/hyeonjun.cho/Documents/joylangcenter/.ai-agent-common/skills/slp-trend/SKILL.md`를 읽고 그 원칙·출처·절차·JSON 형식을 그대로 따른다.
- 주제는 스스로 고른다(지난 호 기록 `STATE/trend-history.jsonl` 참고, 중복·같은 분야 연속 피하기).
- 근거 논문은 반드시 직접 열어 서지를 확인한 것만 쓴다. 확인된 근거가 2편 미만이면 다른 주제로 바꾼다. 세 주제를 시도해도 안 되면 실패 처리.
- JSON은 `STATE/trend-issue.json`에 저장한다.

## 3. 전송

- `/Users/hyeonjun.cho/.orca/bots/joy-bot/trend-notify.py --dry-run < STATE/trend-issue.json` 으로 먼저 검증한다.
- 통과하면 `/Users/hyeonjun.cho/.orca/bots/joy-bot/trend-notify.py < STATE/trend-issue.json` 으로 보낸다. 지난 호 기록은 스크립트가 남긴다.
- 전송은 한 번만. 실패하면 재시도하지 않는다.

## 4. 실패 처리

- 무엇이 왜 실패했는지 한두 줄을 `STATE/trend-failed`에 쓰고 보고한다. Slack에는 보내지 않는다.

## 금지

- 저장소 파일 수정·커밋, 케이스 스터디 채널 외의 Slack 글, 확인하지 않은 서지 인용.

## worker_done 보고

- 성공: 호수, 주제, 근거 논문 제목 / 실패: 사유.
