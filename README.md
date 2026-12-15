# Website

## 에이전트 설정 구조
Claude Code·Codex 작업 규칙은 `.ai-agent-common/` 한곳에 원본을 두고, 에이전트별 폴더에는 등록 설정과 링크만 둔다.

| 위치 | 종류 | 내용 |
|---|---|---|
| `.ai-agent-common/` | 원본 | `RULES.md`(규칙 색인) · `wiki/` · `skills/` · `hooks/` |
| `CLAUDE.md` · `AGENTS.md` | 링크 | → `.ai-agent-common/RULES.md` |
| `.claude/skills` · `.agents/skills` | 링크 | → `.ai-agent-common/skills` (Claude Code `/<이름>`, Codex `$<이름>`) |
| `.claude/settings.json` | 등록 | Claude Code 훅 목록 → `.ai-agent-common/hooks/*.sh` |
| `.codex/hooks.json` | 등록 | Codex 훅 → `.codex/hooks/claude-bridge.sh` 가 `.claude/settings.json` 의 같은 훅 실행 |

- 규칙·skill·훅 내용은 `.ai-agent-common/` 만 고친다. 상세 트리·참조 관계·고칠 곳은 [`.ai-agent-common/README.md`](.ai-agent-common/README.md).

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
