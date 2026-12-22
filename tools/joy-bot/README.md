# joy-bot (Orca 봇)

네이버 블로그 새 글을 홈페이지 게시글로 옮기고, 결과를 Slack #마케팅 채널에 알리는 Orca 봇입니다.

매주 월요일 9시에는 언어치료 최신 동향을 정리한 **📰 JOY 언어치료 매거진**을 케이스 스터디 채널에,
같은 시각에 네이버 서치어드바이저 기반 **📈 주간 네이버 검색 리포트**를 #마케팅 채널에 올립니다.

```
10분마다 precheck.sh (RSS에 새 글?) → 워커가 worker-spec.md대로 게시글 작성·push → 배포 확인 → notify.py로 Slack 알림
매주 월 9시 → 워커가 trend-spec.md대로 자료 조사(slp-trend 스킬) → trend-notify.py로 케이스 스터디 채널에 Block Kit 게시
매주 월 9시 → 워커가 seo-spec.md대로 seo-fetch.mjs(ego-browser)로 서치어드바이저 7일 데이터 수집 → 포인트 작성 → seo-notify.py로 #마케팅에 게시
```

새 자동화를 추가할 때는 [joy-bot 자동화 규칙](../../.ai-agent-common/wiki/joy-bot-automation.md)을 따릅니다.

## 파일

이 폴더가 원본이고, 봇 폴더(`~/.orca/bots/joy-bot/`)의 같은 이름 파일은 여기로 걸린 심볼릭 링크입니다.
수정은 여기서 하고 커밋합니다. **커밋하지 않은 변경이 있으면 저장소가 dirty라 봇이 시작 확인에서 실패 처리합니다.**

| 파일 | 내용 |
|---|---|
| `SOUL.md` | 봇의 역할과 허용 범위 |
| `worker-spec.md` | 워커 지침(게시글 작성 → 커밋·push → 알림) |
| `precheck.sh` | 예약 실행 전 셸 확인. 새 글이 없거나 실행 중·실패 상태면 건너뜀 |
| `blog_lock.py` | precheck.sh가 원본 경로에서 불러오는 블로그 잠금 관리 코드. 별도 링크 불필요 |
| `notify.py` | Slack 알림. 배포가 끝나 글 페이지·대표 이미지가 열릴 때까지 최대 10분 기다린 뒤 링크 미리보기(unfurl)와 함께 보냄 |
| `trend-spec.md` | 주간 매거진 실행 지침. 조사 규칙·출처·JSON 형식은 [`slp-trend` 스킬](../../.ai-agent-common/skills/slp-trend/SKILL.md) |
| `trend-notify.py` | 매거진 JSON을 Block Kit으로 꾸며 케이스 스터디 채널(`C0B8ZBL82H4`)에 게시하고 `state/trend-history.jsonl`에 호수·주제 기록. `--dry-run`은 전송 없이 블록 출력 |
| `seo-spec.md` | 주간 검색 리포트 실행 지침 |
| `seo-fetch.mjs` | ego-browser로 서치어드바이저 콘솔 API(콘텐츠 노출/클릭, 최근 7일)를 읽어 `state/seo-latest.json`에 저장. 세션 만료 시 키체인 `joy-bot-naver` 계정으로 재로그인 |
| `seo-notify.py` | 검색 리포트를 Block Kit으로 꾸며 #마케팅에 게시하고 `state/seo-history/`에 주차별 보관(🆕 키워드 비교용). `--dry-run`은 전송 없이 블록 출력 |
| `avatar.png` | 봇 아바타 (백업용 복사본, 링크 아님) |
| `automations/` | 세 자동화의 주기·precheck·프롬프트 원문과 재등록 명령 |

레포에 넣지 않는 것: `state/`(실행 기록), `MEMORY.md`·`memory/`(봇이 직접 갱신), `AGENTS.md`·`CLAUDE.md`·`bot.json`(Orca가 덮어씀).

## 네이버 블로그 잠금

예약 검사와 워커 명령은 `state/blog.guard`에서 순서대로 실행합니다. 새 글이 있으면 `running.lock`에 무작위 세대 ID를 남깁니다. 워커는 `precheck.sh claim`으로 부모 claude 또는 codex 프로세스의 PID와 시작 시각을 등록합니다. 등록 전에 9분이 지나면 다음 예약 검사에서 잠금을 회수합니다.

macOS에서는 등록할 때 감시자를 하나 띄웁니다. 감시자는 `kqueue`에 `NOTE_EXIT`를 등록한 직후 PID와 시작 시각을 다시 확인합니다. 소유자가 종료되면 `blog.guard`를 잡고 세대와 소유자가 그대로인 경우에만 `running.lock`을 `blog-last.lock`으로 옮깁니다. 정상 완료·실패로 잠금이 사라지거나 세대가 바뀌면 감시자도 종료합니다. 감시자는 RSS 조회, 발송, 실패 기록을 하지 않습니다.

감시자를 실행할 수 없거나 감시가 중단돼도 기존 10분 주기 검사가 소유자 종료를 확인해 잠금을 회수합니다. 소유자가 살아 있거나 조회에 실패하면 잠금을 유지합니다. RSS는 다음 예약 검사에서 확인합니다.

같은 프로세스와 세대만 `record`로 처리 시각을 한 번 갱신하고 알림 후 `finish`로 종료하거나, `fail`로 실패를 남기고 종료할 수 있습니다. 실패 기록과 기존 전송 영수증은 자동으로 지우지 않습니다. 과거 숫자 잠금은 잠금 이후의 `blog-before.json`, 처리 시각 증가와 해당 글의 성공 영수증이 모두 확인돼야 복구합니다. 증거가 부족하면 수동 확인이 필요합니다.

격리 테스트는 저장소 루트에서 `/usr/bin/python3 tools/joy-bot/test_blog_lock.py`로 실행합니다.

`automations/naver-sync.prompt.txt`는 등록용 사본입니다. 기존 Home 프롬프트에 잠금을 직접 지우는 지시가 남아 있다면 원본과 대체 예약 모두에서 해당 지시를 교체해야 합니다. 링크된 워커 지침만 바꿔도 등록된 Home 프롬프트는 그대로입니다.

## 복구 (새 맥 등)

1. Orca에서 `joy-bot` 봇을 만들고(agent: claude) 아바타로 `avatar.png` 지정.
2. 봇 폴더에 이 폴더 파일을 링크:
   ```bash
   for f in SOUL.md worker-spec.md precheck.sh notify.py trend-spec.md trend-notify.py seo-spec.md seo-fetch.mjs seo-notify.py; do
     ln -sf ~/Documents/joylangcenter/tools/joy-bot/$f ~/.orca/bots/joy-bot/$f
   done
   ```
3. Slack 토큰(조이 워크스페이스 joyalarm 앱 봇 토큰 `xoxb-...`)과 서치어드바이저용 네이버 계정을 키체인에 저장:
   `security add-generic-password -s joy-bot-slack -a joy-bot -w '<토큰>'`
   `security add-generic-password -s joy-bot-naver -a <네이버 아이디> -w '<비밀번호>'`
   그리고 ego-browser에서 서치어드바이저에 한 번 로그인해 둔다("로그인 상태 유지" 체크).
4. `~/.orca/bots/joy-bot/state/last-handled`에 마지막으로 반영한 네이버 글의 pubDate(epoch 초)를 적는다. 없으면 RSS의 글을 모두 새 글로 본다.
5. 자동화 등록:
   - 네이버 새 글: 10분 간격, Home 대화에서 실행(`--runs-in chat`), 결과는 대화로(`--results-to chat`), precheck는 `precheck.sh`.
   - 매거진: 매주 월 09:00(Asia/Seoul), Home 대화에서 실행(`--runs-in chat`), 프롬프트는 `trend-spec.md`를 spec으로 워커 하나를 띄움.
   - 검색 리포트: 매주 월 09:00(Asia/Seoul), Home 대화에서 실행(`--runs-in chat`), 프롬프트는 `seo-spec.md`를 spec으로 워커 하나를 띄움.
   - 명령은 `automations/README.md` 참고
6. 매거진 호수는 `state/trend-history.jsonl` 줄 수로 매기므로, 이어서 쓰려면 이 파일도 옮긴다.

## 주의

- 세 자동화 모두 Home Chat에서 실행되고 실제 작업은 워커가 합니다. Home Chat에는 워커의 결과 보고(`worker_done`)만 쌓이고, 작업 과정은 워커 대화에 따로 남습니다.

- 검색 리포트가 실패하면 `state/seo-failed`가 남고, 지우기 전까지 다음 주 실행은 건너뜁니다. 네이버가 캡차·새 기기 인증을 요구하면 ego-browser에서 직접 로그인해 주세요.
- 매거진이 실패하면 `state/trend-failed`에 사유를 남기지만 다음 주 실행은 계속합니다. 발행이 확인되면 이전 실패 기록을 지웁니다.
- 실패하면 `state/failed`가 남고, 지우기 전까지 다음 실행은 건너뜁니다. 원인 확인 후 `rm ~/.orca/bots/joy-bot/state/failed`.
- Home 대화에 `/clear`를 자동화로 보내지 않습니다. 응답이 없어 이후 실행이 모두 막힙니다.
- precheck는 예약 실행에만 적용됩니다. Orca의 Run now는 precheck를 건너뜁니다.
