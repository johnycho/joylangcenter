# 주간 네이버 검색 리포트 — 자동 실행

무인 실행이다. 사람에게 묻지 말고 아래대로 끝까지 진행한 뒤 `worker_done`으로 보고한다.
상태 폴더: `/Users/hyeonjun.cho/.orca/bots/joy-bot/state` (이하 STATE)

## 1. 데이터 가져오기

- `ego-browser nodejs < /Users/hyeonjun.cho/.orca/bots/joy-bot/seo-fetch.mjs`
- 출력에 `SEO_FETCH_OK`가 있어야 한다. `STATE/seo-latest.json`에 최근 7일 서치어드바이저 데이터가 저장된다.
- `SEO_FETCH_LOGIN_BLOCKED`(캡차, 새 기기 인증 등)나 다른 오류면 재시도하지 말고 4번 실패 처리. 로그인 정보를 다른 방법으로 넣거나 우회하지 않는다.

## 2. 이번 주 포인트 쓰기

- `STATE/seo-latest.json`과, 있으면 `STATE/seo-history/`의 가장 최근 파일(지난주)을 비교해 마케팅 담당자가 바로 쓸 수 있는 관찰 2~3개를 쓴다. 한 줄에 80자 이내.
- 숫자에 근거한 것만 쓴다. 예: 새로 들어온 키워드, 노출은 많은데 CTR이 낮은 키워드나 페이지(제목, 설명 개선 후보), 클릭이 크게 는 페이지, 검사명 키워드 비중.
- **합계, 비율, 차이는 암산하지 않고 반드시 스크립트로 계산한다.** `STATE/seo-latest.json`을 읽는 `python3 -c` 등으로 계산하고, 그 결과 숫자만 그대로 옮긴다. 비율은 분모가 무엇인지(예: "키워드 TOP 30 클릭 합계", "전체 검색 클릭")를 문장에 밝힌다.
- 데이터에 그대로 있는 숫자(키워드별 클릭·노출·CTR 등)도 파일에서 다시 읽어 옮긴다. 기억에 의존하지 않는다.
- worker_done 보고에는 포인트마다 계산에 쓴 명령과 결과를 함께 적는다.
- 원인을 단정하지 않는다("~ 때문"보다 "~ 이후 늘었다").
- 페이지를 가리킬 때는 주소나 슬러그(`joy-info-...`)를 그대로 쓰지 말고 `{/blog/<slug>}`, `{/docs/<경로>}`, `{/}`처럼 사이트 경로를 중괄호로 감싼다. `seo-notify.py`가 실제 글 제목 링크로 바꾼다.
- 가운데점(·)은 쓰지 않는다. 나열은 쉼표로.
- `{"insights": ["...", "..."]}` 형식으로 `STATE/seo-insights.json`에 저장한다.

## 3. 전송

- `/Users/hyeonjun.cho/.orca/bots/joy-bot/seo-notify.py --dry-run < STATE/seo-insights.json` 으로 먼저 검증한다.
- 통과하면 `/Users/hyeonjun.cho/.orca/bots/joy-bot/seo-notify.py < STATE/seo-insights.json` 으로 #마케팅 채널에 보낸다. 지난주 비교용 기록은 스크립트가 남긴다.
- 전송은 한 번만. 실패하면 재시도하지 않는다.

## 4. 실패 처리

- 무엇이 왜 실패했는지 한두 줄을 `STATE/seo-failed`에 쓰고 보고한다. Slack에는 보내지 않는다.

## 금지

- 저장소 파일 수정·커밋, 서치어드바이저 설정 변경(사이트 등록·삭제, 요청 등), #마케팅 외의 Slack 글.

## worker_done 보고

- 성공: 클릭·노출 합계, 키워드 1위, 이번 주 포인트 / 실패: 사유.
