# .ai-agent-common — 프로젝트 규칙 중앙 관리

조이 언어발달센터 홈페이지 작업 규칙을 **wiki(참조) · skill(절차) · hook(자동 검증)** 으로 분리해 한곳에서 관리한다.
에이전트(Claude Code·Codex)와 무관한 원본은 모두 이 폴더에 두고, 에이전트 폴더에는 그 에이전트 전용인 것(등록 파일, 훅 입출력 변환 어댑터)과 이 폴더로 가는 링크만 둔다.

## 에이전트 설정 구조

### 폴더 트리
표시: **원본**(에이전트 무관, 내용을 고치는 곳) · **전용**(한 에이전트 전용 원본) · **등록**(에이전트가 읽는 설정) · **링크**(심볼릭 링크, 직접 고치지 않음)
```
.ai-agent-common/                  원본
├── README.md                      원본  이 문서(색인)
├── RULES.md                       원본  규칙 색인(루트 CLAUDE.md·AGENTS.md 가 가리킴)
├── wiki/                          원본  참조 문서(규칙의 "무엇/왜")
│   ├── blog-authoring.md                게시글(.mdx) 작성 상세 규칙
│   ├── git-account.md                   Git 계정(johnycho) 정책
│   ├── vercel-deploy.md                 Vercel 배포는 사용자 확인 후 진행
│   └── joy-bot-automation.md            joy-bot(Orca) 자동화 공통 규칙
├── skills/                        원본  실행 절차(규칙의 "어떻게", 호출형)
│   ├── blog-post/SKILL.md               네이버 블로그 → 홈페이지 게시글 변환
│   ├── deploy-relay/SKILL.md            Cusdis→Slack relay Vercel 배포(실행 전 확인)
│   └── slp-trend/SKILL.md               언어치료 동향 매거진 → Slack(joy-bot 주간 자동)
└── hooks/                         원본  자동 검증 검사 본문(정규화 입력 → 결과 코드, 아래 "검사 스크립트 약속")
    ├── check-git-account.sh             커밋·푸시 때 johnycho 계정인지 검증(셸 명령 실행 전)
    └── restore-git-account.sh           커밋·푸시 뒤 gh 활성 계정 원복(셸 명령 실행 후)

CLAUDE.md                          링크  → .ai-agent-common/RULES.md (Claude Code 지침)
AGENTS.md                          링크  → .ai-agent-common/RULES.md (Codex 지침)
.claude/
├── settings.json                  등록  Claude Code 훅 목록(run-check.sh <검사> 형태)
├── hooks/
│   └── run-check.sh               전용  Claude 훅 입출력 ↔ 정규화 입력·결과 코드 변환 후 검사 실행
├── settings.local.json            등록  개인 권한 설정, 커밋하지 않음(사용자 전역 git ignore)
└── skills                         링크  → .ai-agent-common/skills
.agents/
└── skills                         링크  → .ai-agent-common/skills (Codex 가 읽는 skill 위치)
.codex/
├── hooks.json                     등록  Codex 훅 목록(이벤트마다 run-check.sh 하나)
└── hooks/
    ├── run-check.sh               전용  Codex 훅 입출력 변환(apply_patch 경로 추출·확인 창 대체 포함) 후,
    │                                    .claude/settings.json 에 등록된 검사를 같은 순서로 실행
    ├── run-check.test.py          전용  두 에이전트의 결과가 같은지(--before <ref> 면 그 ref 와 전후도) 비교
    ├── trust-check.py             전용  Codex 훅 신뢰가 지금 hooks.json 과 맞는지 확인(--trust 면 신뢰 기록)
    └── trust-check.test.py        전용  trust-check.py 를 가짜 codex app-server 로 확인(실제 Codex 설정 안 건드림)
```
- 이 레포에는 `.codex/rules/`, `.githooks/` 가 없다. Codex 어댑터는 `.codex/rules/*.rules` 가 있으면 읽고, 없으면 확인 창이 필요한 훅 결과(`ask`)를 Codex 에서 막는다.

### 참조 관계
| 참조하는 쪽 | 방식 | 가리키는 곳 | 쓰는 에이전트 |
|---|---|---|---|
| `CLAUDE.md` | 링크 | `.ai-agent-common/RULES.md` | Claude Code |
| `AGENTS.md` | 링크 | `.ai-agent-common/RULES.md` | Codex |
| `.claude/skills/<이름>` | 링크 | `.ai-agent-common/skills/<이름>` (스킬마다 하나) | Claude Code |
| `.claude/skills/joy-progress` | 폴더 | Claude 전용 mod(입력창 위 joy-bot 자동화 상태·승인 대기·git 계정 표시). 사용법은 그 폴더 README | Claude Code |
| `.agents/skills` | 링크 | `.ai-agent-common/skills` | Codex |
| `.claude/settings.json` | 설정 안 경로 | `.claude/hooks/run-check.sh <검사>` | Claude Code |
| `.claude/hooks/run-check.sh` | 실행 | `.ai-agent-common/hooks/<검사>.sh` | Claude Code |
| `.codex/hooks.json` | 실행 | `.codex/hooks/run-check.sh <이벤트>` | Codex |
| `.codex/hooks/run-check.sh` | 설정 읽기 + 실행 | `.claude/settings.json` 의 검사 목록 → `.ai-agent-common/hooks/<검사>.sh` | Codex |
| `.ai-agent-common/hooks/*.sh` | — | 어느 에이전트 파일도 참조하지 않는다(정규화 입력만 읽음) | 둘 다 |
| `RULES.md`·skill 본문 | 문서 안 경로(레포 루트 기준) | `.ai-agent-common/wiki/*.md` 등 | 둘 다 |

### 무엇을 고칠 때 어디를 고치나
| 바꾸는 것 | 고칠 곳 |
|---|---|
| 규칙·wiki·skill·검사 스크립트 내용 | `.ai-agent-common/` 만 |
| `.codex/hooks.json` 자체(이벤트·명령) | 고친 뒤 `python3 .codex/hooks/trust-check.py` — `modified` 면 Codex 에서 `/hooks` 로 다시 신뢰 |
| 훅 입출력 형식(에이전트 쪽 변화) | 그 에이전트의 `run-check.sh` 만(`.claude/hooks/` 또는 `.codex/hooks/`). 고친 뒤 `python3 .codex/hooks/run-check.test.py --before HEAD` |
| 훅 추가·순서 변경 | `.ai-agent-common/hooks/<검사>.sh` 작성(약속은 아래) + `.claude/settings.json` 에 `bash "$CLAUDE_PROJECT_DIR/.claude/hooks/run-check.sh" <검사>` 로 등록. Codex 는 어댑터가 같은 등록을 읽어 따라간다(`.codex/hooks.json` 은 고치지 않음 — 고치면 다시 신뢰 필요). 고친 뒤 `python3 .codex/hooks/run-check.test.py` |
| Codex 에서 확인 창이 필요한 명령 | `.codex/rules/*.rules` 의 `prompt` 규칙(지금은 없음, 필요하면 만든다) |
| 새 skill | `.ai-agent-common/skills/<이름>/SKILL.md`. 머리말 `name`·`description` 필수. 본문 경로는 레포 루트 기준(`.claude/skills`·`.agents/skills` 링크로 읽혀 `../../` 상대 경로가 깨진다) |
| 새 wiki | `.ai-agent-common/wiki/` 에 만들고 이 README 와 `RULES.md` 색인에 한 줄 추가 |
| 링크(`CLAUDE.md`·`AGENTS.md`·`.claude/skills/<이름>`·`.agents/skills`) | 고치지 않는다. 새 skill 을 만들면 `.claude/skills/<이름>` 링크(`../../.ai-agent-common/skills/<이름>`)를 하나 건다 |

### 사용자 범위 설정(레포 밖)
- Codex 프로젝트 신뢰: `~/.codex/config.toml` 의 `[projects."<레포 경로>"]`. 신뢰해야 레포의 `.codex/` 설정을 읽는다.
- Codex 훅 신뢰: Codex 에서 `/hooks` 로 신뢰하면 `~/.codex/config.toml` 의 `[hooks.state."<레포>/.codex/hooks.json:<이벤트>:..."]` 에 해시가 남는다. `.codex/hooks.json` 이 바뀌면 다시 신뢰해야 동작한다(`.claude/settings.json`·검사·어댑터 스크립트만 바꾸면 다시 신뢰할 필요 없음).
- 신뢰 확인: `python3 .codex/hooks/trust-check.py` — Codex(`codex app-server` 의 `hooks/list`)에 물어 이 레포 `.codex/hooks.json` 훅마다 `trusted`·`untrusted`(기록 없음)·`modified`(기록 뒤 hooks.json 이 바뀜)를 낸다. 모두 `trusted` 가 아니면 exit 1 과 "/hooks 로 다시 신뢰" 안내. codex 가 없으면 건너뛰고 exit 0.
  - 돌릴 때: `.codex/hooks.json` 을 고친 뒤(커밋 전엔 `modified` 가 정상), 그 변경을 커밋·pull 한 뒤, Codex 에서 훅이 안 도는 것 같을 때.
  - `--trust`: `/hooks` 대신 Codex 가 계산한 현재 해시를 그대로 신뢰로 기록한다(`config/value/write`, `hooks.state` upsert). 쓰기 전에 `config.toml` 을 `config.toml.bak-<시각>` 으로 백업하고 이 레포 훅만 다룬다. hooks.json 변경을 직접 확인한 뒤에만 쓴다.
  - 스크립트를 고쳤으면 `python3 .codex/hooks/trust-check.test.py`(가짜 codex 로 확인).

### 검사 스크립트 약속
`.ai-agent-common/hooks/<검사>.sh` 는 에이전트 훅 형식을 모른다. 어댑터(`.claude/hooks/run-check.sh`·`.codex/hooks/run-check.sh`)가 입력을 아래 환경변수로 바꿔 넘기고(표준 입력은 비어 있음), 종료 코드를 각 에이전트의 출력으로 바꾼다.

| 입력 | 값 |
|---|---|
| `HOOK_EVENT` | `pre_tool`(도구 실행 전) · `post_tool`(실행 후) · `user_prompt`(사용자 메시지) · `other` |
| `HOOK_TOOL` | `shell`(셸 명령) · `edit`(파일 편집) · `other` |
| `HOOK_CMD` | 셸 명령 문자열(`shell` 일 때) |
| `HOOK_PATHS` | 편집 대상 절대 경로, 여러 개면 줄바꿈 구분(`edit` 일 때) |
| `HOOK_PROMPT` | 사용자 메시지(`user_prompt` 일 때) |
| `HOOK_CWD`·`HOOK_PROJECT_DIR`·`HOOK_AGENT` | 작업 폴더 · 레포 루트 · `claude`/`codex`(안내 문구용, 판정에 쓰지 않는다) |

| 결과 | 뜻 | Claude | Codex |
|---|---|---|---|
| exit 0 (+stderr 안내) | 통과 | 통과 | 통과 |
| exit 2 + stderr 사유 | 차단 | exit 2 | `pre_tool` 은 deny JSON, 그 밖 exit 2 |
| exit 3 + stdout 사유 | 사용자 확인 | `ask` 확인 창 | `.codex/rules` prompt 규칙이 잡는 단독 명령이면 통과(Codex 확인 창), 아니면 막고 안내 |
| 그 밖 | 검사 오류 | 막지 않음(exit 1) | 막지 않음(exit 1) |

### 에이전트별 호출 차이
- skill 호출: Claude Code `/<이름>` ↔ Codex `$<이름>`. 사용자 확인: `AskUserQuestion` 선택지 창 ↔ 번호 선택지 텍스트. 상세는 [RULES.md](RULES.md) 의 "에이전트별 차이" 절.

## 사용
- **게시글 작성**: `/blog-post` 스킬 호출 또는 "게시글 작성해줘" → skill이 wiki 규칙을 따름.
- **규칙 확인/수정**: `wiki/` 문서를 본다. 규칙이 바뀌면 wiki를 갱신하고, 절차가 바뀌면 skill을, 자동화가 바뀌면 hook을 수정.
- **hook**: `git commit`/`git push` 시 gh 활성 계정이 johnycho가 아니면 차단·안내. (`.claude/settings.json`에 등록, Codex 는 `.codex/hooks.json` 의 어댑터가 같은 등록을 읽어 실행)
- **Vercel 배포**: `vercel`/`vercel --prod` 등은 실행 전 사용자에게 물어보고 승인받은 뒤 진행. → [wiki/vercel-deploy.md](wiki/vercel-deploy.md)

## 참고
- 네이버 새 글 자동 반영 봇(Orca joy-bot) 설정 원본: [`tools/joy-bot/`](../tools/joy-bot/README.md) — 봇 폴더는 여기로 심볼릭 링크.
- 저장소 루트 `CLAUDE.md`·`AGENTS.md`는 이 폴더의 `RULES.md`로 가는 링크다. `RULES.md`는 개요와 이 폴더로의 포인터 역할만 한다(상세는 wiki·skill).
- `.claude/settings.local.json`은 개인용(gitignore).
