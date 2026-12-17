# Website

## 에이전트 설정 구조
Claude Code·Codex 작업 규칙은 에이전트와 무관한 원본을 `.ai-agent-common/` 한곳에 두고, 에이전트별 폴더에는 그 에이전트 전용인 것(등록 설정, 훅 입출력 변환 어댑터)과 링크만 둔다.

| 위치 | 종류 | 내용 |
|---|---|---|
| `.ai-agent-common/` | 원본 | `RULES.md`(규칙 색인) · `wiki/` · `skills/` · `hooks/`(검사 본문, 정규화 입력 → 결과 코드) |
| `CLAUDE.md` · `AGENTS.md` | 링크 | → `.ai-agent-common/RULES.md` |
| `.claude/skills/<이름>` | 링크 | → `.ai-agent-common/skills/<이름>` (Claude Code `/<이름>`, 스킬마다 하나) |
| `.claude/skills/joy-progress` | 폴더 | Claude 전용 mod (joy-bot 자동화 상태 표시) |
| `.agents/skills` | 링크 | → `.ai-agent-common/skills` (Codex `$<이름>`) |
| `.claude/settings.json` | 등록 | Claude Code 훅 목록 → `.claude/hooks/run-check.sh <검사>` |
| `.claude/hooks/run-check.sh` | Claude 전용 | Claude 훅 입출력 ↔ 정규화 입력·결과 코드 변환 후 `.ai-agent-common/hooks/<검사>.sh` 실행 |
| `.codex/hooks.json` | 등록 | Codex 훅(이벤트마다 하나) → `.codex/hooks/run-check.sh` |
| `.codex/hooks/run-check.sh` | Codex 전용 | Codex 훅 입출력 변환, 검사 목록은 `.claude/settings.json` 의 등록을 같은 순서로 따른다 |

- 규칙·skill·검사 내용은 `.ai-agent-common/` 만 고친다. 훅 형식(입출력)이 바뀌면 해당 에이전트 폴더의 어댑터만 고친다. 상세 트리·참조 관계·고칠 곳은 [`.ai-agent-common/README.md`](.ai-agent-common/README.md).

This website is built using [Docusaurus](https://docusaurus.io/), a modern static website generator.

### Installation

```
$ yarn
```

### Local Development

```
$ yarn start
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server.

### Build

```
$ yarn build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

### Deployment

Using SSH:

```
$ USE_SSH=true yarn deploy
```

Not using SSH:

```
$ GIT_USER=<Your GitHub username> yarn deploy
```

If you are using GitHub pages for hosting, this command is a convenient way to build the website and push to the `gh-pages` branch.
