# .claude — 프로젝트 규칙 중앙 관리

조이 언어발달센터 홈페이지 작업 규칙을 **wiki(참조) · skill(절차) · hook(자동 검증)** 으로 분리해 한곳에서 관리한다.

## 구조
```
.claude/
├── README.md              ← 이 문서 (색인)
├── settings.json          ← Claude Code 설정(hook 등록) — 저장소 공유
├── wiki/                  ← 참조 문서(규칙의 "무엇/왜")
│   ├── blog-authoring.md  · 게시글(.mdx) 작성 상세 규칙
│   ├── git-account.md     · Git 계정(johnycho) 정책
│   ├── vercel-deploy.md   · Vercel 배포는 사용자 확인 후 진행
│   └── joy-bot-automation.md · joy-bot(Orca) 자동화 공통 규칙(실행 구조·파일·Slack 형식)
├── skills/                ← 실행 절차(규칙의 "어떻게", 호출형)
│   ├── blog-post/SKILL.md    · 네이버 블로그 → 홈페이지 게시글 변환 절차 (/blog-post)
│   ├── deploy-relay/SKILL.md · Cusdis→Slack relay Vercel 배포 절차 (/deploy-relay, 실행 전 확인)
│   └── slp-trend/SKILL.md    · 언어치료 동향 매거진 → Slack 케이스 스터디 채널 (/slp-trend, joy-bot 주간 자동)
└── hooks/                 ← 자동 검증/강제
    └── check-git-account.sh · 커밋·푸시 시 johnycho 계정인지 검증(PreToolUse)
```

Codex 세션도 같은 규칙을 쓴다(차이는 루트 `CLAUDE.md` 의 "에이전트별 차이").
```
AGENTS.md                  → CLAUDE.md 링크 (Codex 지침)
.agents/skills/<이름>      → .claude/skills/<이름> 링크 (Codex skill, `$<이름>`)
.agents/wiki               → .claude/wiki 링크 (skill 본문의 상대 경로가 Codex 에서도 맞도록)
.codex/hooks.json          ← Codex hook 등록 (이벤트마다 브리지 하나)
.codex/hooks/claude-bridge.sh·.py ← .claude/settings.json 의 훅을 Codex 입력·출력에 맞춰 그대로 실행
.codex/hooks/claude-bridge.test.py ← 두 에이전트의 훅 결과가 같은지 확인
```
skill 을 새로 만들면 `.agents/skills/` 에 같은 이름의 링크도 만든다(`ln -s ../../.claude/skills/<이름> .agents/skills/<이름>`).

## 사용
- **게시글 작성**: `/blog-post` 스킬 호출 또는 "게시글 작성해줘" → skill이 wiki 규칙을 따름.
- **규칙 확인/수정**: `wiki/` 문서를 본다. 규칙이 바뀌면 wiki를 갱신하고, 절차가 바뀌면 skill을, 자동화가 바뀌면 hook을 수정.
- **hook**: `git commit`/`git push` 시 gh 활성 계정이 johnycho가 아니면 차단·안내. (`settings.json`에 등록)
- **Vercel 배포**: `vercel`/`vercel --prod` 등은 실행 전 사용자에게 물어보고 승인받은 뒤 진행. → [wiki/vercel-deploy.md](wiki/vercel-deploy.md)

## 참고
- 네이버 새 글 자동 반영 봇(Orca joy-bot) 설정 원본: [`tools/joy-bot/`](../tools/joy-bot/README.md) — 봇 폴더는 여기로 심볼릭 링크.
- 저장소 루트 `CLAUDE.md`는 개요와 이 폴더로의 포인터 역할만 한다(상세는 여기).
- `settings.local.json`은 개인용(gitignore).
