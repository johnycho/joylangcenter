# joy-bot (Orca 봇)

네이버 블로그 새 글을 홈페이지 게시글로 옮기고, 결과를 Slack #마케팅 채널에 알리는 Orca 봇입니다.

```
10분마다 precheck.sh (RSS에 새 글?) → 워커가 worker-spec.md대로 게시글 작성·push → 배포 확인 → notify.py로 Slack 알림
```

## 파일

이 폴더가 원본이고, 봇 폴더(`~/.orca/bots/joy-bot/`)의 같은 이름 파일은 여기로 걸린 심볼릭 링크입니다.
수정은 여기서 하고 커밋합니다. **커밋하지 않은 변경이 있으면 저장소가 dirty라 봇이 시작 확인에서 실패 처리합니다.**

| 파일 | 내용 |
|---|---|
| `SOUL.md` | 봇의 역할과 허용 범위 |
| `worker-spec.md` | 워커 지침(게시글 작성 → 커밋·push → 알림) |
| `precheck.sh` | 예약 실행 전 셸 확인. 새 글이 없거나 실행 중·실패 상태면 건너뜀 |
| `notify.py` | Slack 알림. 배포가 끝나 글 페이지·대표 이미지가 열릴 때까지 최대 10분 기다린 뒤 링크 미리보기(unfurl)와 함께 보냄 |
| `avatar.png` | 봇 아바타 (백업용 복사본, 링크 아님) |

레포에 넣지 않는 것: `state/`(실행 기록), `MEMORY.md`·`memory/`(봇이 직접 갱신), `AGENTS.md`·`CLAUDE.md`·`bot.json`(Orca가 덮어씀).

## 복구 (새 맥 등)

1. Orca에서 `joy-bot` 봇을 만들고(agent: claude) 아바타로 `avatar.png` 지정.
2. 봇 폴더에 이 폴더 파일을 링크:
   ```bash
   for f in SOUL.md worker-spec.md precheck.sh notify.py; do
     ln -sf ~/Documents/joylangcenter/tools/joy-bot/$f ~/.orca/bots/joy-bot/$f
   done
   ```
3. Slack 토큰(조이 워크스페이스 joyalarm 앱 봇 토큰 `xoxb-...`)을 키체인에 저장:
   `security add-generic-password -s joy-bot-slack -a joy-bot -w '<토큰>'`
4. `~/.orca/bots/joy-bot/state/last-handled`에 마지막으로 반영한 네이버 글의 pubDate(epoch 초)를 적는다. 없으면 RSS의 글을 모두 새 글로 본다.
5. 자동화 등록: 10분 간격, Home 대화에서 실행(`--runs-in chat`), 결과는 대화로(`--results-to chat`), precheck는 `precheck.sh`.

## 주의

- 실패하면 `state/failed`가 남고, 지우기 전까지 다음 실행은 건너뜁니다. 원인 확인 후 `rm ~/.orca/bots/joy-bot/state/failed`.
- Home 대화에 `/clear`를 자동화로 보내지 않습니다. 응답이 없어 이후 실행이 모두 막힙니다.
- precheck는 예약 실행에만 적용됩니다. Orca의 Run now는 precheck를 건너뜁니다.
