# 조이 언어발달센터 네이버 새 글 → 홈페이지 게시글

무인 실행이다. 사람에게 묻지 말고 아래 규칙으로 끝까지 진행한 뒤 `worker_done`으로 보고한다.
상태 폴더: `/Users/hyeonjun.cho/.orca/bots/joy-bot/state` (이하 STATE)

## 0. 잠금 등록 (다른 작업 전에 한 번만)

- `/Users/hyeonjun.cho/.orca/bots/joy-bot/precheck.sh claim`을 단독 실행하고 출력된 세대 ID를 보관한다. 이후 명령의 `<ID>`에는 이 값을 그대로 넣는다. 셸이 바뀌어도 같은 에이전트에서 실행한다.
- 모든 잠금 명령은 종료 코드 0일 때만 다음 단계로 넘어간다. 오류가 나면 즉시 중단하고 worker_done으로만 보고한다. 재등록, 상태 파일 직접 변경, 알림, 4번 실패 처리를 하지 않는다.

## 1. 시작 확인 (하나라도 걸리면 아무것도 바꾸지 말고 4번 실패 처리)

- 작업 위치는 `/Users/hyeonjun.cho/Documents/joylangcenter`, 브랜치는 `main`.
- `git status --porcelain`이 비어 있어야 한다(사람이 작업 중일 수 있음).
- `git pull --ff-only origin main` 성공.

## 2. 게시글 작성

- `.ai-agent-common/skills/blog-post/SKILL.md`와 `.ai-agent-common/wiki/blog-authoring.md`를 읽고 그 절차·규칙을 그대로 따른다.
- 대상: 네이버 RSS(`https://rss.blog.naver.com/joylangcenter.xml`)에서 pubDate가 `STATE/last-handled`(epoch 초)보다 새로운 글 전부. 홈페이지에 이미 같은 제목의 글이 있으면 건너뛴다.
- 작성자 질문 단계 대신 `authors: [ dayea-lee ]`로 고정한다.
- `npm run build`가 통과해야 한다. 실패하면 커밋하지 말고 4번 실패 처리.

## 3. 반영

- `gh auth switch --hostname github.com --user johnycho`
- 새 게시글 파일(`blog/*.mdx`, `static/img/blog/`, `static/downloads/`)만 `git add`한다. 다른 파일은 건드리지 않는다.
- 커밋 메시지는 기존 형식: 1건이면 `신규 게시글: <제목>`, 여러 건이면 `신규 게시글 N개 추가: <제목1> + <제목2>`.
- `git push origin main` (force 금지).
- 성공·실패와 관계없이 마지막에 `gh auth switch --hostname github.com --user johny-cho`로 되돌린다.
- push가 성공하면 이번에 반영한 글 중 가장 늦은 pubDate(epoch 초)로 `/Users/hyeonjun.cho/.orca/bots/joy-bot/precheck.sh record <ID> <epoch>`를 실행한다. 모두 이미 있던 글이면 RSS 최신 pubDate로 실행한다.
- 아래 Slack 알림 단계가 끝나면(전송 실패·생략 포함) `/Users/hyeonjun.cho/.orca/bots/joy-bot/precheck.sh finish <ID>`를 실행하고 worker_done으로 보고한다.

## 4. 실패 처리

- 작업 폴더에 남은 미커밋 변경은 지우지 말고 그대로 둔다(사람이 확인).
- gh 계정은 `johny-cho`로 되돌린다.
- `/Users/hyeonjun.cho/.orca/bots/joy-bot/precheck.sh fail <ID> "<실패 사유 한두 줄>"`로 실패를 기록하고 잠금을 닫는다. 성공한 경우에만 아래 실패 알림을 한 번 보낸다. 재시도하지 않는다.

## 금지

- Vercel 배포(`vercel` 명령), 기존 게시글·다른 파일 수정, force push, 다른 브랜치·저장소 작업.

## Slack 알림 (반영했거나 실패했을 때만)

- 새 글이 없어 아무것도 안 했으면 보내지 않는다.
- 반영: 아래 JSON을 `/Users/hyeonjun.cho/.orca/bots/joy-bot/notify.py`의 표준 입력으로 넘긴다.
  `{"status":"success","posts":[{"title":"<제목>","url":"https://joylangcenter.com/blog/<slug>"}]}`
  - notify.py는 배포가 끝나 글 페이지와 대표 이미지가 열릴 때까지 최대 10분 기다린 뒤 보낸다(Slack 미리보기용). 바로 끝나지 않아도 정상이다.
- 실패: `/Users/hyeonjun.cho/.orca/bots/joy-bot/notify.py --failure "<옮기던 글 제목>"` (제목을 모르면 인자 없이). 받는 사람은 개발자가 아니므로 사유는 넘기지 않는다. 사유는 `STATE/failed`와 worker_done 보고에만 적는다.
- 알림 전송이 실패해도 작업 결과는 바꾸지 않고 worker_done 보고에 그 사실만 적는다.

## worker_done 보고

- 반영: 글 제목, 파일, 커밋 해시 / 새 글 없음 / 실패: 사유와 남은 변경 여부.
